import { useCallback, useEffect, useRef, useState } from "react";
import Sidebar, { type CoverLetterDraft, type CvPrompt } from "../../components/Sidebar";
import Toasts, { type Toast } from "../../components/Toasts";
import { encodeFile } from "../../lib/files";
import { readAndHash } from "../../lib/hash";
import type { CapturedJob } from "../../lib/linkedin/extract";
import { send } from "../../lib/messaging";
import type { ApplicationStatus, CV, CVVersion } from "../../lib/api/types";
import type { SerialisedError } from "../../lib/api/errors";
import { postToContentScript, readEnvelope, type ToPanelMessage } from "../../lib/panel-messaging";
import { summarise, type QueueSummary } from "../../lib/queue/queue";
import { watchQueue } from "../../lib/queue/storage";

/**
 * The panel is everything the sidebar does — capturing a CV match, saving
 * the application — except reading the LinkedIn page itself, which only the
 * content script can do. It runs as a genuine standalone extension page,
 * loaded into an <iframe> by the content script specifically so LinkedIn's
 * own page JavaScript (its Easy Apply modal's focus trap, keyboard-shortcut
 * handling) cannot see or intercept typing here — that was the whole reason
 * this lives in a separate document instead of being injected directly.
 */

/** The content script always runs on the actual LinkedIn page. */
const PARENT_ORIGIN = "https://www.linkedin.com";

const errorMessage = (error: unknown): string => {
  const serialised = error as SerialisedError;
  return serialised?.message ?? "Something went wrong.";
};

export default function PanelApp() {
  const [job, setJob] = useState<CapturedJob | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const [cvs, setCvs] = useState<CV[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [cvNotice, setCvNotice] = useState<string | null>(null);
  const [cvBusy, setCvBusy] = useState(false);
  const [cvPrompt, setCvPrompt] = useState<CvPrompt | null>(null);

  const [coverLetter, setCoverLetter] = useState<CoverLetterDraft>({
    mode: "text",
    text: "",
    file: null,
    capturedFrom: null,
    error: null,
  });

  const [sync, setSync] = useState<QueueSummary>({ state: "synced", pending: 0, failed: 0 });

  const pendingCV = useRef<{ file: File; bytes: ArrayBuffer | null } | null>(null);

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
    postToContentScript({ type: "CLOSE" }, PARENT_ORIGIN);
  }, []);

  // Everything the content script hands over: the captured job (fresh or
  // not), a real CV file picked on LinkedIn's own field, or a cover letter
  // file/text captured from LinkedIn's own fields.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== PARENT_ORIGIN) return;
      const message = readEnvelope<ToPanelMessage>(event);
      if (!message) return;

      switch (message.type) {
        case "OPEN":
          if (message.fresh) {
            setJob(message.job);
            setSelectedVersionId(null);
            setCvNotice(null);
            setCvPrompt(null);
            setCvBusy(false);
            setCoverLetter({ mode: "text", text: "", file: null, capturedFrom: null, error: null });
            pendingCV.current = null;
          } else {
            setJob((current) => current ?? message.job);
          }
          void refreshCVs();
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

  const save = useCallback(
    async (input: { status: ApplicationStatus; note: string; job: CapturedJob }) => {
      const file = coverLetter.mode === "file" ? coverLetter.file : null;
      const result = await send({
        type: "SAVE_APPLICATION",
        application: {
          company_name: input.job.companyName,
          job_title: input.job.jobTitle,
          job_description: input.job.jobDescription,
          job_url: input.job.jobUrl,
          cv_version_id: selectedVersionId,
          status: input.status,
          applied_at: new Date().toISOString(),
          cover_letter_text:
            coverLetter.mode === "text" && coverLetter.text.trim() !== "" ? coverLetter.text : null,
          note: input.note.trim() === "" ? null : input.note,
        },
        coverLetterFile: file ? await encodeFile(file) : undefined,
      });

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

      if (result.created?.duplicate_warning) {
        toast("pending", `You have applied to ${result.created.duplicate_warning.company_name} before.`);
      }
      close();
    },
    [close, coverLetter, refreshSync, selectedVersionId, toast],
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
        onSave={save}
      />
    </>
  );
}
