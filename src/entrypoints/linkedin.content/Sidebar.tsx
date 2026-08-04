import { useMemo, useRef, useState } from "react";
import { APPLICATION_STATUSES, type ApplicationStatus, type CV, type CVVersion } from "../../lib/api/types";
import { isAcceptedCoverLetterFile } from "../../lib/coverletter/keywords";
import type { CapturedJob } from "../../lib/linkedin/extract";
import type { QueueSummary } from "../../lib/queue/queue";

export interface CoverLetterDraft {
  mode: "text" | "file";
  text: string;
  file: File | null;
  /** The wording on the field it was captured from, for the provenance line. */
  capturedFrom: string | null;
  error: string | null;
}

export type CvPrompt =
  | {
      kind: "confirm";
      cvId: string;
      cvName: string;
      lastUsedAt: string | null;
      lastCompany: string | null;
      version: CVVersion | null;
      canUpload: boolean;
    }
  | { kind: "unknown"; filename: string; canUpload: boolean }
  /** Known CV group, unreadable bytes — the file has to be chosen again. */
  | { kind: "repick"; cvName: string; cvId: string };

export type PromptChoice =
  | { action: "use-existing"; version: CVVersion | null }
  | { action: "new-version"; cvId: string }
  | { action: "upload-new" }
  /**
   * Silently re-fetches this resume's real bytes from LinkedIn (the same
   * mechanism used when advancing past this step), then carries out `then`
   * directly — rather than opening the OS file picker, or re-running the
   * match and asking the same question again once bytes exist. "Choose the
   * file yourself" stays available separately, as an explicit choice.
   */
  | { action: "try-download"; then: { action: "upload-new" } | { action: "new-version"; cvId: string } }
  | { action: "skip" };

interface SidebarProps {
  job: CapturedJob;
  cvs: CV[];
  cvBusy: boolean;
  cvNotice: string | null;
  cvPrompt: CvPrompt | null;
  selectedVersionId: string | null;
  coverLetter: CoverLetterDraft;
  sync: QueueSummary;
  onClose: () => void;
  onJobChange: (job: CapturedJob) => void;
  onSelectVersion: (id: string | null) => void;
  onPickCVFile: (file: File) => void | Promise<void>;
  onResolvePrompt: (choice: PromptChoice) => void | Promise<void>;
  onCoverLetterChange: (draft: CoverLetterDraft) => void;
  onRetrySync: () => Promise<void>;
  onSave: (input: { status: ApplicationStatus; note: string; job: CapturedJob }) => Promise<void>;
}

const SYNC_COPY = {
  synced: { label: "Synced", tone: "text-stamp" },
  pending: { label: "Pending", tone: "text-pending" },
  failed: { label: "Failed", tone: "text-fault" },
} as const;

const formatDate = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export default function Sidebar(props: SidebarProps) {
  const { job, cvs, cvPrompt, coverLetter, sync } = props;
  const [status, setStatus] = useState<ApplicationStatus>("Applied");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const cvFileInput = useRef<HTMLInputElement>(null);
  const clFileInput = useRef<HTMLInputElement>(null);

  const versions = useMemo(
    () => cvs.flatMap((cv) => (cv.versions ?? []).map((version) => ({ cv, version }))),
    [cvs],
  );

  const ready = job.companyName.trim() !== "" && job.jobTitle.trim() !== "" && job.jobUrl.trim() !== "";

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await props.onSave({ status, note, job });
    } catch (error) {
      const message = (error as { message?: string })?.message ?? "The save did not go through.";
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label="ApplyMind"
      className="am-slide-in fixed top-0 right-0 z-[2147483001] flex h-screen w-[380px] flex-col border-l border-rule bg-paper shadow-[-1px_0_0_rgba(0,0,0,0.04)]"
    >
      <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
        <div>
          <p className="font-ledger text-[11px] tracking-[0.18em] text-ink-soft uppercase">ApplyMind</p>
          <h2 className="mt-0.5 text-[15px] font-semibold">This application</h2>
        </div>
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Close ApplyMind"
          className="cursor-pointer rounded-sm px-2 py-1 font-ledger text-[13px] text-ink-soft hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
        >
          ✕
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* Captured from the page. The left rule is the ledger margin; every
            captured value sits to the right of it, editable in place. */}
        <Section title="Captured from this page">
          <div className="border-l border-rule pl-3">
            <Entry label="Company" value={job.companyName} onChange={(value) => props.onJobChange({ ...job, companyName: value })} />
            <Entry label="Title" value={job.jobTitle} onChange={(value) => props.onJobChange({ ...job, jobTitle: value })} />
            <Entry label="URL" value={job.jobUrl} onChange={(value) => props.onJobChange({ ...job, jobUrl: value })} />
            <Row label="Site" value={job.siteName} />
            <Row label="Date" value={formatDate(job.capturedAt)} />
            <details className="mt-2">
              <summary className="cursor-pointer font-ledger text-[11px] text-ink-soft">
                Job description ({job.jobDescription.length} characters)
              </summary>
              <textarea
                value={job.jobDescription}
                onChange={(event) => props.onJobChange({ ...job, jobDescription: event.target.value })}
                rows={6}
                className="mt-2 w-full resize-y rounded-sm border border-rule bg-paper-raised p-2 text-[12px] leading-relaxed focus-visible:border-ink focus-visible:outline-none"
              />
            </details>
          </div>
        </Section>

        <Section title="CV sent">
          {props.cvBusy && <p className="font-ledger text-[12px] text-ink-soft">Checking this file against your records…</p>}

          {props.cvNotice && !props.cvBusy && (
            <p className="mb-2 border-l-2 border-stamp bg-stamp-soft px-2 py-1.5 text-[12px]">{props.cvNotice}</p>
          )}

          {cvPrompt && <Prompt prompt={cvPrompt} onResolve={props.onResolvePrompt} onRepick={() => cvFileInput.current?.click()} />}

          <label className="mt-2 block font-ledger text-[11px] tracking-wide text-ink-soft uppercase">
            Choose a saved CV
          </label>
          <select
            value={props.selectedVersionId ?? ""}
            onChange={(event) => props.onSelectVersion(event.target.value || null)}
            className="mt-1 w-full rounded-sm border border-rule bg-paper-raised px-2 py-1.5 text-[13px] focus-visible:border-ink focus-visible:outline-none"
          >
            <option value="">No CV linked</option>
            {versions.map(({ cv, version }) => (
              <option key={version.id} value={version.id}>
                {cv.name} — {version.original_filename}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => cvFileInput.current?.click()}
            className="mt-2 cursor-pointer font-ledger text-[12px] text-ink underline underline-offset-2 hover:text-stamp"
          >
            Upload a different CV
          </button>
          <input
            ref={cvFileInput}
            type="file"
            accept=".pdf,.doc,.docx"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void props.onPickCVFile(file);
              event.target.value = "";
            }}
          />
        </Section>

        <Section title="Cover letter">
          <div className="flex gap-1 font-ledger text-[11px]">
            {(["text", "file"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => props.onCoverLetterChange({ ...coverLetter, mode, error: null })}
                className={[
                  "cursor-pointer rounded-sm border px-2 py-1 uppercase tracking-wide",
                  coverLetter.mode === mode ? "border-ink bg-ink text-paper" : "border-rule text-ink-soft hover:border-ink-soft",
                ].join(" ")}
              >
                {mode === "text" ? "Text" : "File"}
              </button>
            ))}
          </div>

          {coverLetter.mode === "text" ? (
            <>
              {coverLetter.capturedFrom && (
                <p className="mt-2 font-ledger text-[11px] text-ink-soft">
                  Captured from the “{coverLetter.capturedFrom}” field.
                </p>
              )}
              <textarea
                value={coverLetter.text}
                onChange={(event) => props.onCoverLetterChange({ ...coverLetter, text: event.target.value })}
                rows={5}
                placeholder="Paste or type what you sent."
                className="mt-1 w-full resize-y rounded-sm border border-rule bg-paper-raised p-2 text-[12px] leading-relaxed focus-visible:border-ink focus-visible:outline-none"
              />
            </>
          ) : (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => clFileInput.current?.click()}
                className="cursor-pointer rounded-sm border border-rule bg-paper-raised px-2 py-1.5 font-ledger text-[12px] hover:border-ink"
              >
                {coverLetter.file ? coverLetter.file.name : "Attach a PDF, DOCX or DOC"}
              </button>
              <input
                ref={clFileInput}
                type="file"
                accept=".pdf,.doc,.docx"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const accepted = isAcceptedCoverLetterFile(file.name);
                  props.onCoverLetterChange({
                    ...coverLetter,
                    mode: "file",
                    file: accepted ? file : null,
                    error: accepted ? null : `${file.name} is not a PDF, DOCX or DOC.`,
                  });
                  event.target.value = "";
                }}
              />
            </div>
          )}

          {coverLetter.error && <p className="mt-2 text-[12px] text-fault">{coverLetter.error}</p>}
        </Section>

        <Section title="Status and note">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as ApplicationStatus)}
            className="w-full rounded-sm border border-rule bg-paper-raised px-2 py-1.5 text-[13px] focus-visible:border-ink focus-visible:outline-none"
          >
            {APPLICATION_STATUSES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            placeholder="Anything worth remembering about this one."
            className="mt-2 w-full resize-y rounded-sm border border-rule bg-paper-raised p-2 text-[12px] focus-visible:border-ink focus-visible:outline-none"
          />
        </Section>
      </div>

      <footer className="border-t border-rule px-4 py-3">
        <div className="flex items-center justify-between font-ledger text-[11px]">
          <span className={SYNC_COPY[sync.state].tone}>
            {SYNC_COPY[sync.state].label}
            {sync.pending > 0 && ` · ${sync.pending} waiting`}
            {sync.failed > 0 && ` · ${sync.failed} need attention`}
          </span>
          {sync.state !== "synced" && (
            <button
              type="button"
              onClick={() => void props.onRetrySync()}
              className="cursor-pointer underline underline-offset-2 hover:text-stamp"
            >
              Retry now
            </button>
          )}
        </div>

        {saveError && <p className="mt-2 text-[12px] text-fault">{saveError}</p>}
        {!ready && <p className="mt-2 text-[12px] text-ink-soft">Add a company, title and URL before saving.</p>}

        <button
          type="button"
          disabled={!ready || saving}
          onClick={() => void save()}
          className="mt-2 w-full cursor-pointer rounded-sm bg-ink px-3 py-2 text-[13px] font-semibold text-paper disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
        >
          {saving ? "Saving…" : "Save application"}
        </button>
      </footer>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-rule px-4 py-3">
      <h3 className="mb-2 font-ledger text-[11px] tracking-[0.14em] text-ink-soft uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 py-1 text-[12px]">
      <span className="w-16 shrink-0 font-ledger text-ink-soft">{label}</span>
      <span className="font-ledger">{value}</span>
    </div>
  );
}

function Entry({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-2 py-1 text-[12px]">
      <span className="w-16 shrink-0 font-ledger text-ink-soft">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Not found — add it"
        className="w-full border-b border-transparent bg-transparent py-0.5 font-ledger hover:border-rule focus-visible:border-ink focus-visible:outline-none"
      />
    </label>
  );
}

/** The three outcomes that need the user to decide something. */
function Prompt({
  prompt,
  onResolve,
  onRepick,
}: {
  prompt: CvPrompt;
  onResolve: (choice: PromptChoice) => void | Promise<void>;
  onRepick: () => void;
}) {
  const shell = "mb-2 rounded-sm border-l-2 border-pending bg-[#fbf3e4] px-2 py-2 text-[12px] leading-snug";
  const action =
    "cursor-pointer rounded-sm border border-rule bg-paper-raised px-2 py-1 font-ledger text-[11px] hover:border-ink";
  const manualLink =
    "cursor-pointer font-ledger text-[11px] text-ink-soft underline underline-offset-2 hover:text-ink";

  /**
   * ApplyMind's LinkedIn detection only ever gives approximate matches for a
   * resume picked from LinkedIn's own history (filename + a rounded size) —
   * there are never real bytes to work with until something actually fetches
   * them. When there are none yet, this fetches them silently and carries
   * out the same choice directly once they arrive, rather than asking the
   * same question again; "choose the file yourself" stays one click away
   * regardless, as an explicit, separate choice.
   */
  const resolveOrFetch = (choice: { action: "new-version"; cvId: string } | { action: "upload-new" }, canUpload: boolean) =>
    canUpload ? onResolve(choice) : onResolve({ action: "try-download", then: choice });

  const manualPickLink = (
    <button type="button" className={manualLink} onClick={onRepick}>
      Or choose the file yourself
    </button>
  );

  if (prompt.kind === "confirm") {
    return (
      <div className={shell}>
        <p>
          This looks like <strong>{prompt.cvName}</strong>
          {prompt.lastCompany ? `, last used for ${prompt.lastCompany}` : ""}
          {prompt.lastUsedAt ? ` on ${formatDate(prompt.lastUsedAt)}` : ""}. Is it the same file?
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <button type="button" className={action} onClick={() => void onResolve({ action: "use-existing", version: prompt.version })}>
            Same file
          </button>
          <button
            type="button"
            className={action}
            onClick={() => void resolveOrFetch({ action: "new-version", cvId: prompt.cvId }, prompt.canUpload)}
          >
            New version of it
          </button>
          <button
            type="button"
            className={action}
            onClick={() => void resolveOrFetch({ action: "upload-new" }, prompt.canUpload)}
          >
            A different CV
          </button>
          {!prompt.canUpload && manualPickLink}
        </div>
      </div>
    );
  }

  if (prompt.kind === "unknown") {
    return (
      <div className={shell}>
        <p>
          <strong>{prompt.filename}</strong> is not in your records yet.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <button
            type="button"
            className={action}
            onClick={() => void resolveOrFetch({ action: "upload-new" }, prompt.canUpload)}
          >
            Upload it now
          </button>
          <button type="button" className={action} onClick={() => void onResolve({ action: "skip" })}>
            Skip and pick below
          </button>
          {!prompt.canUpload && manualPickLink}
        </div>
      </div>
    );
  }

  return (
    <div className={shell}>
      <p>
        This looks like a new version of <strong>{prompt.cvName}</strong>. ApplyMind will try to fetch it from
        LinkedIn automatically.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={action}
          onClick={() => void onResolve({ action: "try-download", then: { action: "new-version", cvId: prompt.cvId } })}
        >
          Fetch it automatically
        </button>
        <button type="button" className={action} onClick={() => void onResolve({ action: "skip" })}>
          Skip
        </button>
        {manualPickLink}
      </div>
    </div>
  );
}
