import { useCallback, useEffect, useRef, useState } from "react";
import Sidebar, {
    type CoverLetterDraft,
    type CvPrompt,
    type DuplicateNotice,
    type SaveInput,
} from "../../components/Sidebar";
import Toasts, { type Toast } from "../../components/Toasts";
import { encodeFile } from "@/lib/files";
import { readAndHash } from "@/lib/hash";
import type { CapturedJob } from "@/lib/linkedin/extract";
import { send } from "@/lib/messaging";
import type { CV, CVVersion } from "@/lib/api/types";
import type { SerialisedError } from "@/lib/api/errors";
import {
    parentOriginFromLocation,
    postToContentScript,
    readEnvelope,
    type PanelMode,
    type ToPanelMessage,
} from "@/lib/panel-messaging";
import { summarise, type QueueSummary } from "@/lib/queue/queue";
import { watchQueue } from "@/lib/queue/storage";

/**
 * The panel is everything the sidebar does — capturing a CV match, saving
 * the application — except reading the page itself, which only the content
 * script can do. It runs as a genuine standalone extension page, loaded into
 * an <iframe> by the content script specifically so the host page's own
 * JavaScript (LinkedIn's Easy Apply focus trap, an ATS form's keyboard
 * handling) cannot see or intercept typing here.
 *
 * Since Phase 13 the host page may be LinkedIn or a company's own application
 * site, so the origin to trust is not a constant: the content script puts its
 * origin in this page's URL and every message is checked against it.
 */
const PARENT_ORIGIN = parentOriginFromLocation();

const errorMessage = (error: unknown): string => {
    const serialised = error as SerialisedError;
    return serialised?.message ?? "Something went wrong.";
};

export default function PanelApp() {
    const [job, setJob] = useState<CapturedJob | null>(null);
    const [toasts, setToasts] = useState<Toast[]>([]);

    // create on LinkedIn, complete on the company's own site.
    const [mode, setMode] = useState<PanelMode>("create");
    const [applicationId, setApplicationId] = useState<string | null>(null);

    const [cvs, setCvs] = useState<CV[]>([]);
    const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
    const [cvNotice, setCvNotice] = useState<string | null>(null);
    const [cvBusy, setCvBusy] = useState(false);
    const [cvPrompt, setCvPrompt] = useState<CvPrompt | null>(null);
    const [duplicate, setDuplicate] = useState<DuplicateNotice | null>(null);
    const [demo, setDemo] = useState(false);

    useEffect(() => {
        void (async () => {
            try {
                setDemo((await send({ type: "IS_CONFIGURED" })).guest);
            } catch {
                // Not knowing is not worth showing anything about.
            }
        })();
    }, []);

    const [coverLetter, setCoverLetter] = useState<CoverLetterDraft>({
        mode: "text",
        text: "",
        file: null,
        capturedFrom: null,
        error: null,
    });

    const [sync, setSync] = useState<QueueSummary>({ state: "synced", pending: 0, failed: 0 });

    const pendingCV = useRef<{ file: File; bytes: ArrayBuffer | null } | null>(null);
    /**
     * The application the duplicate warning was about. "Save it anyway" updates
     * this one rather than attempting a second row the database would refuse.
     */
    const confirmedDuplicateId = useRef<string | null>(null);

    const toast = useCallback((tone: Toast["tone"], message: string) => {
        const entry: Toast = { id: crypto.randomUUID(), tone, message };
        setToasts((current) => [...current, entry]);
        window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== entry.id)), 5000);
    }, []);

    const refreshSync = useCallback(async () => {
        try {
            setSync(await send({ type: "QUEUE_SUMMARY" }));
        } catch {
            // A summary is a nicety; never worth a message to the user.
        }
    }, []);

    useEffect(() => {
        void refreshSync();
        return watchQueue((entries) => setSync(summarise(entries)));
    }, [refreshSync]);

    const refreshCVs = useCallback(async () => {
        try {
            const { cvs: list } = await send({ type: "LIST_CVS" });
            setCvs(list);
        } catch (error) {
            toast("fault", errorMessage(error));
        }
    }, [toast]);

    const selectVersion = useCallback((version: CVVersion, notice: string) => {
        setSelectedVersionId(version.id);
        setCvNotice(notice);
        setCvPrompt(null);
    }, []);

    /** Flow 3, from the panel side. The backend runs the decision tree; this carries out whichever of the four outcomes came back. */
    const handleCVFile = useCallback(
        async (file: File) => {
            setCvBusy(true);
            setCvPrompt(null);
            setCvNotice(null);
            try {
                const { sha256, bytes } = await readAndHash(file);
                pendingCV.current = { file, bytes };

                const result = await send({
                    type: "MATCH_CV",
                    query: {
                        sha256_hash: sha256 ?? undefined,
                        filename: file.name,
                        file_size_bytes: bytes ? file.size : undefined,
                    },
                });

                const canUpload = bytes !== null;

                if (result.outcome === "matched" && result.version) {
                    selectVersion(result.version, `CV matched: ${result.version.original_filename}`);
                    return;
                }

                if (result.outcome === "new_version" && result.cv) {
                    if (!canUpload) {
                        setCvPrompt({ kind: "repick", cvName: result.cv.name });
                        return;
                    }
                    const uploaded = await send({
                        type: "UPLOAD_CV",
                        file: await encodeFile(file, pendingCV.current?.bytes ?? undefined),
                        cvId: result.cv.id,
                    });
                    await refreshCVs();
                    selectVersion(uploaded.version, `New version of ${uploaded.cv.name} saved.`);
                    toast("stamp", `New version of ${uploaded.cv.name} detected and saved.`);
                    return;
                }

                if (result.outcome === "needs_confirmation" && result.confirmation && result.cv) {
                    setCvPrompt({
                        kind: "confirm",
                        cvId: result.cv.id,
                        cvName: result.confirmation.cv_name,
                        lastUsedAt: result.confirmation.last_used_at,
                        lastCompany: result.confirmation.last_company,
                        version: result.version ?? null,
                        canUpload,
                    });
                    return;
                }

                setCvPrompt({ kind: "unknown", filename: file.name, canUpload });
            } catch (error) {
                toast("fault", errorMessage(error));
            } finally {
                setCvBusy(false);
            }
        },
        [refreshCVs, selectVersion, toast],
    );

    const uploadPendingCV = useCallback(
        async (cvId?: string) => {
            const pending = pendingCV.current;
            if (!pending?.bytes) {
                toast("fault", "That file could not be read. Choose it again to save it.");
                return;
            }
            setCvBusy(true);
            try {
                const uploaded = await send({
                    type: "UPLOAD_CV",
                    file: await encodeFile(pending.file, pending.bytes),
                    cvId,
                });
                await refreshCVs();
                selectVersion(uploaded.version, `Saved as ${uploaded.cv.name}.`);
            } catch (error) {
                toast("fault", errorMessage(error));
            } finally {
                setCvBusy(false);
            }
        },
        [refreshCVs, selectVersion, toast],
    );

    const close = useCallback(() => {
        if (PARENT_ORIGIN) postToContentScript({ type: "CLOSE" }, PARENT_ORIGIN);
    }, []);

    // Everything the content script hands over: the captured job (fresh or
    // not), a real CV file picked on the page's own field, or a cover letter
    // file/text captured from it.
    useEffect(() => {
        if (!PARENT_ORIGIN) return;

        const onMessage = (event: MessageEvent) => {
            if (event.origin !== PARENT_ORIGIN) return;
            const message = readEnvelope<ToPanelMessage>(event);
            if (!message) return;

            switch (message.type) {
                case "OPEN":
                    setMode(message.mode);
                    setApplicationId(message.applicationId ?? null);
                    if (message.fresh) {
                        setJob(message.job);
                        setSelectedVersionId(null);
                        setCvNotice(null);
                        setCvPrompt(null);
                        setCvBusy(false);
                        setDuplicate(null);
                        setCoverLetter({ mode: "text", text: "", file: null, capturedFrom: null, error: null });
                        pendingCV.current = null;
                    } else {
                        setJob((current) => current ?? message.job);
                    }
                    void refreshCVs();
                    // Checked on open, for both paths. The warning is only useful while
                    // there is still a decision to make — finding out at Save that this
                    // is a repeat is later than the user needs to know, and the external
                    // path already behaved this way. Both now match.
                    //
                    // Nothing is filtered out: on the complete path the record being
                    // resumed is itself the evidence that this is a repeat, and on the
                    // create path every match is a company match worth seeing.
                    void (async () => {
                        try {
                            const found = await send({
                                type: "CHECK_DUPLICATE",
                                query: {
                                    company: message.job.companyName,
                                    title: message.job.jobTitle,
                                    jobUrl: message.job.jobUrl,
                                },
                            });
                            if (found.duplicate && (found.matches ?? []).length > 0) {
                                const matches = found.matches ?? [];
                                const likely = found.likely_same_job ?? [];
                                const exact =
                                    matches.find((application) => application.job_url === message.job.jobUrl) ??
                                    likely[0] ??
                                    matches[0] ??
                                    null;
                                confirmedDuplicateId.current = exact?.id ?? null;

                                setDuplicate({
                                    companyName: found.company_name ?? message.job.companyName,
                                    likelySame: likely,
                                    crossSite: found.cross_site ?? [],
                                    matches,
                                });
                            }
                        } catch {
                            // A check that cannot be made never blocks anything.
                        }
                    })();
                    break;
                case "CV_FILE":
                    void handleCVFile(message.file);
                    break;
                case "COVER_LETTER_FILE":
                    setCoverLetter((current) => ({
                        ...current,
                        mode: "file",
                        file: message.accepted ? message.file : null,
                        error: message.accepted ? null : `${message.file.name} is not a PDF, DOCX or DOC, so it cannot be attached.`,
                    }));
                    break;
                case "COVER_LETTER_TEXT":
                    if (message.value.trim() === "") break;
                    setCoverLetter((current) => ({
                        ...current,
                        mode: "text",
                        text: message.value,
                        capturedFrom: message.capturedFrom,
                    }));
                    break;
            }
        };

        window.addEventListener("message", onMessage);
        postToContentScript({ type: "READY" }, PARENT_ORIGIN);
        return () => window.removeEventListener("message", onMessage);
    }, [handleCVFile, refreshCVs]);

    const coverLetterText =
        coverLetter.mode === "text" && coverLetter.text.trim() !== "" ? coverLetter.text : null;
    const coverLetterFile = coverLetter.mode === "file" ? coverLetter.file : null;

    /** Flow 2, steps 28–39: the external form is submitted, finish the record. */
    const finish = useCallback(
        async (input: SaveInput, id: string) => {
            // Encoded up front rather than inline in the message below, and with its
            // own failure handling.
            //
            // A File handle only stays readable while the page that produced it is
            // alive. On the duplicate path the panel is opened a second time with
            // fresh: false, which deliberately preserves whatever was already
            // captured — so the File can be a stale handle from the previous page,
            // and reading it rejects. Inline in the argument list that rejection
            // happened before send() was ever called, taking down the whole
            // completion with a DOMException that is not an Error and stringifies to
            // "[object Object]". The application matters more than the attachment:
            // if the bytes cannot be read, complete without them and say so.
            let encodedCoverLetter;
            let coverLetterReadError: string | null = null;
            if (coverLetterFile) {
                try {
                    encodedCoverLetter = await encodeFile(coverLetterFile);
                } catch {
                    coverLetterReadError = coverLetterFile.name;
                }
            }

            let result;
            try {
                result = await send({
                    type: "COMPLETE_APPLICATION",
                    applicationId: id,
                    completion: {
                        cv_version_id: selectedVersionId,
                        cover_letter_text: coverLetterText,
                        note: input.note.trim() === "" ? null : input.note,
                        completed_at: new Date().toISOString(),
                    },
                    coverLetterFile: encodedCoverLetter,
                });
            } catch (error) {
                // Already complete is not a failure. It happens for entirely ordinary
                // reasons — a tab left open and pressed twice, a job opened again a
                // week later.
                //
                // But it must not silently discard what the user captured this time
                // round. Completion only moves the status; if the status has already
                // moved, the CV and cover letter still need somewhere to go, and that
                // is an ordinary update to the record that already exists. Without
                // this, re-applying to a job with a different CV appeared to work and
                // changed nothing.
                if ((error as { code?: string })?.code === "already_completed") {
                    try {
                        await send({
                            type: "UPDATE_APPLICATION",
                            applicationId: id,
                            application: {
                                company_name: input.job.companyName,
                                job_title: input.job.jobTitle,
                                job_description: input.job.jobDescription,
                                job_url: input.job.jobUrl,
                                cv_version_id: selectedVersionId,
                            },
                            coverLetterText,
                            coverLetterFile: encodedCoverLetter,
                        });
                        toast("stamp", "Already complete — updated with what you sent this time.");
                    } catch {
                        // The update is the salvage path, not the point. If it fails too,
                        // the original answer still stands: the application is complete.
                        toast("stamp", "Already marked complete.");
                    }

                    if (PARENT_ORIGIN) {
                        postToContentScript({ type: "COMPLETED", applicationId: id, queued: false }, PARENT_ORIGIN);
                    }
                    close();
                    return;
                }
                throw error;
            }

            if (coverLetterReadError) {
                toast("fault", `${coverLetterReadError} could not be read, so it was not attached. Everything else was saved.`);
            }

            void refreshSync();

            if (PARENT_ORIGIN) {
                postToContentScript({ type: "COMPLETED", applicationId: id, queued: result.queued }, PARENT_ORIGIN);
            }

            if (result.queued) {
                toast("pending", "You're offline. Marked complete here and queued to sync.");
                close();
                return;
            }

            if (result.coverLetterError) {
                toast("fault", `Application completed, but the cover letter file did not attach: ${result.coverLetterError.message}`);
            }

            const score = result.completed?.application.ai_score;
            toast(
                "stamp",
                score === null || score === undefined ? "Application completed." : `Application completed. AI match score: ${score}/10.`,
            );
            close();
        },
        [close, coverLetterFile, coverLetterText, refreshSync, selectedVersionId, toast],
    );

    const save = useCallback(
        async (input: SaveInput) => {
            if (mode === "complete" && applicationId) {
                await finish(input, applicationId);
                return;
            }

            // The pre-flight. Asking before the write is the only way "cancel" can
            // mean anything — POST /applications reports the same warning, but by
            // then the application exists. A check that cannot be made is not allowed
            // to stop a save, so every failure here falls through to saving.
            if (!input.confirmedDuplicate) {
                try {
                    const found = await send({
                        type: "CHECK_DUPLICATE",
                        query: {
                            company: input.job.companyName,
                            title: input.job.jobTitle,
                            jobUrl: input.job.jobUrl,
                        },
                    });
                    if (found.duplicate) {
                        const likely = found.likely_same_job ?? [];
                        const matches = found.matches ?? [];
                        // Prefer the posting that looks like this same job; fall back to the
                        // company's most recent, which is what the warning lists anyway.
                        const exact =
                            matches.find((application) => application.job_url === input.job.jobUrl) ??
                            likely[0] ??
                            matches[0] ??
                            null;
                        confirmedDuplicateId.current = exact?.id ?? null;

                        setDuplicate({
                            companyName: found.company_name ?? input.job.companyName,
                            likelySame: likely,
                            crossSite: found.cross_site ?? [],
                            matches,
                        });
                        return;
                    }
                } catch {
                    // Offline, or the check itself failed. Save anyway.
                }
            }

            setDuplicate(null);

            // Same reasoning as in finish(): encoded up front so an unreadable file
            // cannot reject inside the argument list and take the save with it.
            let encodedCoverLetter;
            let coverLetterReadError: string | null = null;
            if (coverLetterFile) {
                try {
                    encodedCoverLetter = await encodeFile(coverLetterFile);
                } catch {
                    coverLetterReadError = coverLetterFile.name;
                }
            }

            const captured = {
                company_name: input.job.companyName,
                job_title: input.job.jobTitle,
                job_description: input.job.jobDescription,
                job_url: input.job.jobUrl,
                cv_version_id: selectedVersionId,
            };

            // "Save it anyway" on a posting already on record. The backend allows one
            // row per job url — that constraint is what stops the same job being
            // tracked twice — so the honest outcome is to bring the existing record up
            // to date with what was just captured, and say that is what happened.
            // The user is told plainly rather than being shown "Saved" for something
            // that was not created.
            const existingId = confirmedDuplicateId.current;
            if (input.confirmedDuplicate && existingId) {
                const existing = duplicate?.matches.find((application) => application.id === existingId) ?? null;

                // Only overwrite what was actually captured this time. Re-applying with
                // no CV selected must not blank the CV that is already on record — that
                // link is the whole point of the product, and PUT replaces every field
                // it is sent, so an unselected dropdown would otherwise erase it.
                const updated = await send({
                    type: "UPDATE_APPLICATION",
                    applicationId: existingId,
                    application: {
                        company_name: input.job.companyName.trim() || (existing?.company_name ?? ""),
                        job_title: input.job.jobTitle.trim() || (existing?.job_title ?? ""),
                        job_description: input.job.jobDescription.trim() || (existing?.job_description ?? ""),
                        job_url: input.job.jobUrl.trim() || (existing?.job_url ?? ""),
                        cv_version_id: selectedVersionId ?? existing?.cv_version_id ?? null,
                    },
                    coverLetterText,
                    coverLetterFile: encodedCoverLetter,
                });
                confirmedDuplicateId.current = null;
                void refreshSync();

                if (coverLetterReadError) {
                    toast("fault", `${coverLetterReadError} could not be read, so it was not attached.`);
                } else if (updated?.coverLetterError) {
                    toast("fault", `Updated, but the cover letter did not attach: ${updated.coverLetterError.message}`);
                }
                // The reply can be undefined if the worker went down mid-flight; the
                // update itself still happened, so the company name is a nicety rather
                // than something to fail over.
                const updatedCompany = updated?.application?.company_name ?? input.job.companyName;
                toast("stamp", `Updated your existing ${updatedCompany} application.`);
                close();
                return;
            }

            const result = await send({
                type: "SAVE_APPLICATION",
                application: {
                    ...captured,
                    status: input.status,
                    applied_at: new Date().toISOString(),
                    cover_letter_text: coverLetterText,
                    note: input.note.trim() === "" ? null : input.note,
                },
                coverLetterFile: encodedCoverLetter,
            });

            if (coverLetterReadError) {
                toast("fault", `${coverLetterReadError} could not be read, so it was not attached. Everything else was saved.`);
            }

            void refreshSync();

            if (result.queued) {
                toast("pending", "You're offline. Saved here and queued to sync.");
                close();
                return;
            }

            if (result.coverLetterError) {
                toast("fault", `Application saved, but the cover letter file did not attach: ${result.coverLetterError.message}`);
            }

            const score = result.created?.application.ai_score;
            toast("stamp", score === null || score === undefined ? "Saved." : `Saved. AI match score: ${score}/10.`);
            close();
        },
        [
            applicationId,
            close,
            coverLetter,
            coverLetterFile,
            coverLetterText,
            duplicate,
            finish,
            mode,
            refreshSync,
            selectedVersionId,
            toast,
        ],
    );

    if (!job) return null;

    return (
        <>
            <Toasts toasts={toasts} />
            <Sidebar
                job={job}
                cvs={cvs}
                cvBusy={cvBusy}
                cvNotice={cvNotice}
                cvPrompt={cvPrompt}
                selectedVersionId={selectedVersionId}
                coverLetter={coverLetter}
                sync={sync}
                mode={mode}
                demo={demo}
                duplicate={duplicate}
                onDismissDuplicate={() => setDuplicate(null)}
                onClose={close}
                onJobChange={setJob}
                onSelectVersion={setSelectedVersionId}
                onPickCVFile={handleCVFile}
                onResolvePrompt={async (choice) => {
                    if (choice.action === "use-existing" && choice.version) {
                        selectVersion(choice.version, `Using ${choice.version.original_filename}.`);
                        return;
                    }
                    if (choice.action === "new-version") {
                        await uploadPendingCV(choice.cvId);
                        return;
                    }
                    if (choice.action === "upload-new") {
                        await uploadPendingCV(undefined);
                        return;
                    }
                    setCvPrompt(null);
                }}
                onCoverLetterChange={setCoverLetter}
                onRetrySync={async () => {
                    setSync(await send({ type: "RETRY_QUEUE" }));
                }}
                onDismissFailed={async () => {
                    setSync(await send({ type: "CLEAR_FAILED" }));
                }}
                onSave={save}
            />
        </>
    );
}