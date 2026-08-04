import { useCallback, useEffect, useRef, useState } from "react";
import Dot from "./Dot";
import Sidebar, { type CoverLetterDraft, type CvPrompt } from "./Sidebar";
import Toasts, { type Toast } from "./Toasts";
import { readAndHash } from "../../lib/hash";
import { encodeFile } from "../../lib/files";
import { captureJob, type CapturedJob } from "../../lib/linkedin/extract";
import { downloadSelectedResumeCard } from "../../lib/linkedin/resume-cards";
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
  // without asking them to choose the file again. bytes is null when the page
  // would not let us read the file, or when there was never a real File at
  // all (a saved-resume card selection) — either way, nothing to upload.
  const pendingCV = useRef<{ file: File | null; bytes: ArrayBuffer | null } | null>(null);

  // Distinguishes "still waiting on a try-download attempt" from "the user
  // moved on" for the watchdog below — bumped on every new attempt so a
  // stale timeout from an earlier click can't clobber a newer one.
  const downloadAttempt = useRef(0);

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
   *
   * Shared by both capture paths: a real file upload (sha256 + exact size,
   * bytes available for a follow-up POST /cvs) and a saved-resume card
   * selection (filename + an approximate display size only, no bytes ever —
   * LinkedIn holds those server-side). `canUpload` is what tells the two
   * apart downstream: every "cannot upload" prompt already falls back to
   * ApplyMind's own file picker, which works regardless of which path got us
   * there.
   */
  const runCVMatch = useCallback(
    async (input: {
      filename: string;
      sha256?: string;
      sizeBytes?: number;
      file: File | null;
      bytes: ArrayBuffer | null;
    }) => {
      setCvBusy(true);
      setCvPrompt(null);
      setCvNotice(null);
      try {
        pendingCV.current = { file: input.file, bytes: input.bytes };

        const result = await send({
          type: "MATCH_CV",
          query: {
            sha256_hash: input.sha256,
            filename: input.filename,
            file_size_bytes: input.sizeBytes,
          },
        });

        const canUpload = input.bytes !== null;

        if (result.outcome === "matched" && result.version) {
          selectVersion(result.version, `CV matched: ${result.version.original_filename}`);
          return;
        }

        if (result.outcome === "new_version" && result.cv) {
          if (!canUpload || !input.file) {
            // The tree says this is a new version of a CV we know, but there
            // is nothing to upload — either the page would not let us read the
            // bytes, or this came from a saved-resume card with no File at
            // all. Ask for the file rather than dropping a version on the floor.
            setCvPrompt({ kind: "repick", cvName: result.cv.name, cvId: result.cv.id });
            return;
          }
          const uploaded = await send({
            type: "UPLOAD_CV",
            file: await encodeFile(input.file, pendingCV.current?.bytes ?? undefined),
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

        setCvPrompt({ kind: "unknown", filename: input.filename, canUpload });
      } catch (error) {
        toast("fault", errorMessage(error));
      } finally {
        setCvBusy(false);
      }
    },
    [refreshCVs, selectVersion, toast],
  );

  /** A real file, read from a genuine `<input type="file">` change. */
  const handleCVFile = useCallback(
    async (file: File) => {
      const { sha256, bytes } = await readAndHash(file);
      await runCVMatch({
        filename: file.name,
        sha256: sha256 ?? undefined,
        sizeBytes: bytes ? file.size : undefined,
        file,
        bytes,
      });
    },
    [runCVMatch],
  );

  /**
   * A saved-resume card selected in LinkedIn's Easy Apply modal — including
   * LinkedIn's own default pre-selection, which fires no event at all. There
   * is no File here; only a filename and a rounded display size, which is
   * exactly Flow 3's "hash unavailable" branch, so it goes through the same
   * decision tree and will usually land on the Decision 5 confirmation prompt
   * rather than needing real bytes.
   */
  const handleResumeCard = useCallback(
    async (info: { filename: string; approxSizeBytes: number | null }) => {
      await runCVMatch({
        filename: info.filename,
        sha256: undefined,
        sizeBytes: info.approxSizeBytes ?? undefined,
        file: null,
        bytes: null,
      });
    },
    [runCVMatch],
  );

  /**
   * What to do with the bytes a try-download fetch produces, remembered
   * across that async gap so the user's choice is carried out directly
   * instead of asking again. null means "let runCVMatch decide as normal" —
   * the path a plain Next/Review-triggered background fetch always takes.
   */
  const directUploadIntent = useRef<{ cvId?: string } | null>(null);

  /**
   * LinkedIn's own "Download resume" flow just navigated to its signed
   * direct-download URL. Content scripts cannot read a file the browser
   * saves to disk, so this fetches that same URL ourselves — an ordinary
   * authenticated GET, independent of whatever native download the click
   * also triggers.
   *
   * Two different things can be waiting on this: a background Next/Review
   * capture, which should run through the normal match pipeline like any
   * other file; or an explicit "Upload it now" / "New version of it" click
   * on a prompt that already had no real bytes to act on — that already
   * told us what to do, so re-running the match and asking again would just
   * repeat the same question. directUploadIntent tells the two apart.
   */
  const handleResumeDownloadLink = useCallback(
    async (url: string, filenameHint: string | null) => {
      downloadAttempt.current += 1;
      const intent = directUploadIntent.current;
      directUploadIntent.current = null;

      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not read that resume (status ${response.status}).`);
        const bytes = await response.arrayBuffer();
        const contentType = response.headers.get("content-type") ?? "application/pdf";
        const filename = filenameHint ?? "resume.pdf";
        const file = new File([bytes], filename, { type: contentType });

        if (intent !== null) {
          setCvBusy(true);
          try {
            const uploaded = await send({ type: "UPLOAD_CV", file: await encodeFile(file), cvId: intent.cvId });
            await refreshCVs();
            selectVersion(uploaded.version, `Saved as ${uploaded.cv.name}.`);
          } finally {
            setCvBusy(false);
          }
          return;
        }

        await handleCVFile(file);
      } catch (error) {
        toast("fault", errorMessage(error));
      }
    },
    [handleCVFile, refreshCVs, selectVersion, toast],
  );

  /**
   * "Try to fetch it automatically" from a prompt that had no real bytes.
   * `then` is the action the user actually asked for — "upload it" or
   * "attach as a new version of this CV" — carried out directly by
   * handleResumeDownloadLink once the bytes arrive, rather than re-running
   * the match and showing the same prompt again. If nothing comes back
   * within the watchdog window, this falls back to asking the person to
   * pick the file themselves rather than leaving the sidebar stuck on
   * "Checking…" forever.
   */
  const tryAutomaticDownload = useCallback(
    (then: { cvId?: string }) => {
      const attemptId = ++downloadAttempt.current;
      directUploadIntent.current = then;
      setCvPrompt(null);

      const found = downloadSelectedResumeCard();
      if (!found) {
        directUploadIntent.current = null;
        toast("fault", "Could not find that resume's download button. Choose the file yourself instead.");
        return;
      }

      setCvBusy(true);
      window.setTimeout(() => {
        // A later attempt (or a completed one, which also bumps the counter)
        // means this timeout is stale — only the most recent attempt acts.
        if (downloadAttempt.current !== attemptId) return;
        directUploadIntent.current = null;
        setCvBusy(false);
        toast("fault", "That took too long. Choose the file yourself instead.");
      }, 8000);
    },
    [toast],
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
        // bytes is only ever set alongside a real File (see runCVMatch) — a
        // saved-resume card always sets both to null together.
        const uploaded = await send({
          type: "UPLOAD_CV",
          file: await encodeFile(pending.file!, pending.bytes),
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
      onResumeCard: (info) => {
        if (!active) return;
        openSidebar();
        void handleResumeCard(info);
      },
      onResumeDownloadLink: (url, filenameHint) => {
        if (!active) return;
        openSidebar();
        void handleResumeDownloadLink(url, filenameHint);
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
  }, [active, handleCVFile, handleResumeCard, handleResumeDownloadLink, openSidebar, toast]);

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
            if (choice.action === "try-download") {
              tryAutomaticDownload(choice.then.action === "new-version" ? { cvId: choice.then.cvId } : {});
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
