import { useCallback, useEffect, useRef, useState } from "react";
import Dot from "./Dot";
import Sidebar, { type CoverLetterDraft, type CvPrompt } from "./Sidebar";
import Toasts, { type Toast } from "./Toasts";
import { readAndHash } from "../../lib/hash";
import { encodeFile } from "../../lib/files";
import { captureJob, type CapturedJob } from "../../lib/linkedin/extract";
import { attachWatchers, contextFor } from "../../lib/linkedin/watchers";
import { matchedPhrase } from "../../lib/coverletter/keywords";
import { send } from "../../lib/messaging";
import type { ApplicationStatus, CV, CVVersion } from "../../lib/api/types";
import type { SerialisedError } from "../../lib/api/errors";
import { summarise, type QueueSummary } from "../../lib/queue/queue";
import { watchQueue } from "../../lib/queue/storage";

/**
 * Tracking is remembered per tab and resets on the next visit, which
 * sessionStorage gives us exactly — it is scoped to the tab and cleared when
 * the tab closes, and it survives LinkedIn's client-side navigation.
 */
const ACTIVE_KEY = "applymind:active";

const readActive = (): boolean => {
  try {
    return window.sessionStorage.getItem(ACTIVE_KEY) === "1";
  } catch {
    return false;
  }
};

const writeActive = (active: boolean): void => {
  try {
    window.sessionStorage.setItem(ACTIVE_KEY, active ? "1" : "0");
  } catch {
    // Private mode with storage blocked: tracking just does not persist.
  }
};

const errorMessage = (error: unknown): string => {
  const serialised = error as SerialisedError;
  return serialised?.message ?? "Something went wrong.";
};

export default function App() {
  const [active, setActive] = useState(readActive);
  const [open, setOpen] = useState(false);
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

  // The bytes of the CV the user picked, kept so an upload can follow a match
  // without asking them to choose the file again. Null when the page's upload
  // widget would not let us read it.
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

  /**
   * The dropdown only ever reflects whatever `cvs` last held — a successful
   * upload creates a new version on the backend but does not, on its own,
   * update this local copy. Every place that uploads a CV calls this
   * afterward so the new version actually shows up, not just the toast
   * claiming it saved.
   */
  const refreshCVs = useCallback(async () => {
    try {
      const { cvs: list } = await send({ type: "LIST_CVS" });
      setCvs(list);
    } catch (error) {
      toast("fault", errorMessage(error));
    }
  }, [toast]);

  /**
   * `freshJob` distinguishes "the user just clicked Easy Apply" from "make
   * sure the sidebar is visible while they interact with a field inside it".
   * Only the former should discard whatever job/CV/cover-letter state was
   * left over from a previous application — LinkedIn's job list is a single
   * page, so clicking Easy Apply on a second job without ever closing the
   * sidebar is a normal flow, not a re-open of the same one.
   */
  const openSidebar = useCallback(
    (freshJob = false) => {
      if (freshJob) {
        setJob(captureJob());
        setSelectedVersionId(null);
        setCvNotice(null);
        setCvPrompt(null);
        setCvBusy(false);
        setCoverLetter({ mode: "text", text: "", file: null, capturedFrom: null, error: null });
        pendingCV.current = null;
      } else {
        setJob((current) => current ?? captureJob());
      }
      setOpen(true);
      void refreshCVs();
    },
    [refreshCVs],
  );

  const selectVersion = useCallback((version: CVVersion, notice: string) => {
    setSelectedVersionId(version.id);
    setCvNotice(notice);
    setCvPrompt(null);
  }, []);

  /**
   * Flow 3, from the extension side. The backend runs the decision tree; this
   * carries out whichever of the four outcomes came back.
   */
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
            // The tree says this is a new version of a CV we know, but the page
            // never let us read the bytes, so there is nothing to upload. Ask
            // for the file rather than dropping a version on the floor.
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

  /** Terminal Outcome 4's "upload now", and the two upload branches of Decision 5. */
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

  useEffect(() => {
    return attachWatchers({
      onApplyClick: () => {
        if (!active) {
          // The safety net: tracking was off, but an application is happening
          // now, so turn it on rather than miss it.
          setActive(true);
          writeActive(true);
          toast("stamp", "ApplyMind activated. We detected you are applying. Opening sidebar.");
        }
        openSidebar(true);
      },
      onCVFile: (file) => {
        if (!active) return;
        openSidebar();
        void handleCVFile(file);
      },
      onCoverLetterFile: (file, accepted) => {
        if (!active) return;
        openSidebar();
        setCoverLetter((current) => ({
          ...current,
          mode: "file",
          file: accepted ? file : null,
          error: accepted ? null : `${file.name} is not a PDF, DOCX or DOC, so it cannot be attached.`,
        }));
      },
      onCoverLetterText: (value) => {
        if (!active || value.trim() === "") return;
        const source = document.activeElement;
        const phrase = source instanceof HTMLElement ? matchedPhrase(contextFor(source)) : null;
        setCoverLetter((current) => ({ ...current, mode: "text", text: value, capturedFrom: phrase }));
      },
    });
  }, [active, handleCVFile, openSidebar, toast]);

  const toggleActive = useCallback(() => {
    setActive((current) => {
      const next = !current;
      writeActive(next);
      return next;
    });
  }, []);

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
        setOpen(false);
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
      setOpen(false);
    },
    [coverLetter, refreshSync, selectedVersionId, toast],
  );

  return (
    <>
      <Toasts toasts={toasts} />
      <Dot active={active} sync={sync.state} onToggle={toggleActive} onOpen={openSidebar} />
      {open && (
        <Sidebar
          key={job?.jobUrl ?? "pending"}
          job={job ?? captureJob()}
          cvs={cvs}
          cvBusy={cvBusy}
          cvNotice={cvNotice}
          cvPrompt={cvPrompt}
          selectedVersionId={selectedVersionId}
          coverLetter={coverLetter}
          sync={sync}
          onClose={() => setOpen(false)}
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
      )}
    </>
  );
}
