import { useMemo, useRef, useState } from "react";
import {
  APPLICATION_STATUSES,
  type Application,
  type ApplicationStatus,
  type CV,
  type CVVersion,
} from "@/lib/api/types";
import { isAcceptedCoverLetterFile } from "@/lib/coverletter/keywords";
import type { CapturedJob } from "@/lib/linkedin/extract";
import type { PanelMode } from "@/lib/panel-messaging";
import type { QueueSummary } from "@/lib/queue/queue";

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
    | { kind: "repick"; cvName: string };

export type PromptChoice =
    | { action: "use-existing"; version: CVVersion | null }
    | { action: "new-version"; cvId: string }
    | { action: "upload-new" }
    | { action: "skip" };

/**
 * What the backend found when asked whether this job has been applied to
 * before. Never a blocker: the user always gets to save anyway.
 */
export interface DuplicateNotice {
  companyName: string;
  /** Existing applications whose title looks like this same job. */
  likelySame: Application[];
  /** Of those, the ones saved from a different site. */
  crossSite: Application[];
  /** Everything on record for this company. */
  matches: Application[];
}

export interface SaveInput {
  status: ApplicationStatus;
  note: string;
  job: CapturedJob;
  /** True when the user has seen the duplicate warning and chosen to go ahead. */
  confirmedDuplicate: boolean;
}

interface SidebarProps {
  job: CapturedJob;
  cvs: CV[];
  cvBusy: boolean;
  cvNotice: string | null;
  cvPrompt: CvPrompt | null;
  selectedVersionId: string | null;
  coverLetter: CoverLetterDraft;
  sync: QueueSummary;
  /** create = Flow 1's save. complete = Flow 2's "Mark as complete". */
  mode?: PanelMode;
  /** True when no API key is configured, so nothing here leaves the browser. */
  demo?: boolean;
  duplicate: DuplicateNotice | null;
  onDismissDuplicate: () => void;
  onClose: () => void;
  onJobChange: (job: CapturedJob) => void;
  onSelectVersion: (id: string | null) => void;
  onPickCVFile: (file: File) => void | Promise<void>;
  onResolvePrompt: (choice: PromptChoice) => void | Promise<void>;
  onCoverLetterChange: (draft: CoverLetterDraft) => void;
  onRetrySync: () => Promise<void>;
  /** Drops the entries the backend rejected for good. Nothing else can clear them. */
  onDismissFailed: () => Promise<void>;
  onSave: (input: SaveInput) => Promise<void>;
}

const SYNC_COPY = {
  synced: { label: "Synced", tone: "text-stamp" },
  pending: { label: "Pending", tone: "text-pending" },
  failed: { label: "Failed", tone: "text-fault" },
} as const;

/**
 * Where the demo banner sends someone to sign in.
 *
 * Same redirect-back flow as the popup's own Sign in button — see
 * entrypoints/oauth-callback/App.tsx for the far side of it.
 */
const CONNECT_URL = "https://applymind.dev/connect-extension";

function openConnectWindow() {
  const redirectUri = chrome.runtime.getURL("oauth-callback.html");
  const url = `${CONNECT_URL}?redirect_uri=${encodeURIComponent(redirectUri)}`;

  const width = 420;
  const height = 480;
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 2;
  window.open(url, "applymind-connect", `width=${width},height=${height},left=${left},top=${top},noopener`);
}

const formatDate = (iso: string | null): string =>
    iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export default function Sidebar(props: SidebarProps) {
  const { job, cvs, cvPrompt, coverLetter, sync, duplicate } = props;
  const mode = props.mode ?? "create";
  const completing = mode === "complete";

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

  /**
   * Everything that can arrive here is a failure the user has to read.
   *
   * The background worker sends errors across the message boundary as plain
   * objects (lib/api/errors.ts's SerialisedError), not Error instances, so a
   * bare `.message` is not guaranteed to be useful. In particular an error that
   * has been serialised twice arrives with the literal text "[object Object]"
   * in its message field — a string, so every naive check passes it straight
   * through to the screen. It is treated as absent here, because it tells the
   * user nothing at all.
   */
  const USELESS_MESSAGES = ["[object object]", "undefined", "null", "{}", ""];

  const usable = (value: unknown): value is string =>
      typeof value === "string" && !USELESS_MESSAGES.includes(value.trim().toLowerCase());

  const describeError = (error: unknown): string => {
    if (usable(error)) return error;
    if (error instanceof Error && usable(error.message)) return error.message;

    if (error && typeof error === "object") {
      const shaped = error as {
        message?: unknown;
        error?: { message?: unknown; code?: unknown };
        code?: unknown;
      };

      if (usable(shaped.message)) return shaped.message;
      // The backend's own envelope, if one ever reaches this far unwrapped.
      if (usable(shaped.error?.message)) return shaped.error.message;
      // A code is not prose, but "already_completed" beats "[object Object]".
      if (usable(shaped.code)) return shaped.code.replace(/_/g, " ");
    }

    // The fallback the completion path actually reaches. Nothing upstream
    // survived, and this is the failure that gets here in practice: the
    // application is already on record and already finished.
    return completing
        ? "This application is already saved and marked complete."
        : "The save did not go through.";
  };

  const save = async (confirmedDuplicate = false) => {
    setSaving(true);
    setSaveError(null);
    try {
      await props.onSave({ status, note, job, confirmedDuplicate });
    } catch (error) {
      // Logged as well as shown: the rendered line is for the user, this is for
      // working out why when the message alone is not enough.
      // eslint-disable-next-line no-console
      console.error("applymind: save/complete failed", error);
      setSaveError(describeError(error));
    } finally {
      setSaving(false);
    }
  };

  const saveLabel = completing ? "Mark as complete" : "Save application";
  const savingLabel = completing ? "Finishing…" : "Saving…";

  return (
      <aside
          aria-label="ApplyMind"
          className="am-slide-in fixed top-0 right-0 z-[2147483001] flex h-screen w-[380px] flex-col border-l border-rule bg-paper shadow-[-1px_0_0_rgba(0,0,0,0.04)]"
      >
        <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
          <div>
            <p className="font-ledger text-[11px] tracking-[0.18em] text-ink-soft uppercase">ApplyMind</p>
            <h2 className="mt-0.5 text-[15px] font-semibold">
              {completing ? "Finish this application" : "This application"}
            </h2>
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
          {props.demo && (
              <p className="border-b border-rule bg-[#fbf3e4] px-4 py-2 font-ledger text-[11px] leading-relaxed text-ink">
                <strong>Demo mode.</strong> Everything you do here is saved in this browser only — no
                account, no server, nothing sent anywhere.{" "}
                <button
                    type="button"
                    onClick={openConnectWindow}
                    className="cursor-pointer underline underline-offset-2 hover:text-stamp"
                >
                  Sign in
                </button>{" "}
                to save your applications to your own account.
              </p>
          )}

          {completing && (
              <p className="border-b border-rule bg-stamp-soft px-4 py-2 font-ledger text-[11px] leading-relaxed text-ink">
                Started on LinkedIn, carried over to {job.siteName}. Mark it complete once you have submitted the
                company's form.
              </p>
          )}

          {/* Captured from the page. The left rule is the ledger margin; every
            captured value sits to the right of it, editable in place. */}
          <Section title={completing ? "The job you started" : "Captured from this page"}>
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
                    className="mt-2 w-full resize-y rounded-sm border border-rule bg-paper-raised p-2 text-[12px] leading-relaxed focus-visible:outline-none"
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
                className="mt-1 w-full rounded-sm border border-rule bg-paper-raised px-2 py-1.5 text-[13px] focus-visible:outline-none"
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
              {(["text", "file"] as const).map((letterMode) => (
                  <button
                      key={letterMode}
                      type="button"
                      onClick={() => props.onCoverLetterChange({ ...coverLetter, mode: letterMode, error: null })}
                      className={[
                        "cursor-pointer rounded-sm border px-2 py-1 uppercase tracking-wide",
                        coverLetter.mode === letterMode ? "border-ink bg-ink text-paper" : "border-rule text-ink-soft hover:border-ink-soft",
                      ].join(" ")}
                  >
                    {letterMode === "text" ? "Text" : "File"}
                  </button>
              ))}
            </div>

            {coverLetter.mode === "text" ? (
                <>
                  {coverLetter.capturedFrom && (
                      <p className="mt-2 font-ledger text-[11px] text-ink-soft">
                        Captured from the "{coverLetter.capturedFrom}" field.
                      </p>
                  )}
                  <textarea
                      value={coverLetter.text}
                      onChange={(event) => props.onCoverLetterChange({ ...coverLetter, text: event.target.value })}
                      rows={5}
                      placeholder="Paste or type what you sent."
                      className="mt-1 w-full resize-y rounded-sm border border-rule bg-paper-raised p-2 text-[12px] leading-relaxed focus-visible:outline-none"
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

          <Section title={completing ? "Note" : "Status and note"}>
            {/* Completing means the application is out: the status is Applied by
              definition, so there is nothing to choose. */}
            {!completing && (
                <select
                    value={status}
                    onChange={(event) => setStatus(event.target.value as ApplicationStatus)}
                    className="w-full rounded-sm border border-rule bg-paper-raised px-2 py-1.5 text-[13px] focus-visible:outline-none"
                >
                  {APPLICATION_STATUSES.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                  ))}
                </select>
            )}
            <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder="Anything worth remembering about this one."
                className={[completing ? "" : "mt-2", "w-full resize-y rounded-sm border border-rule bg-paper-raised p-2 text-[12px] focus-visible:outline-none"].join(" ")}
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
            <span className="flex gap-2">
            {/* Retry only ever helps a pending entry — a failed one was rejected
                by the backend and would be rejected identically next time. */}
              {sync.pending > 0 && (
                  <button
                      type="button"
                      onClick={() => void props.onRetrySync()}
                      className="cursor-pointer underline underline-offset-2 hover:text-stamp"
                  >
                    Retry now
                  </button>
              )}
              {/* Without this a permanently rejected save leaves a red badge with
                no way out: retrying cannot fix it, and nothing else clears it.
                Dismissing is the only honest action left, so it has to exist. */}
              {sync.failed > 0 && (
                  <button
                      type="button"
                      onClick={() => void props.onDismissFailed()}
                      className="cursor-pointer underline underline-offset-2 hover:text-fault"
                  >
                    Dismiss {sync.failed === 1 ? "it" : "them"}
                  </button>
              )}
          </span>
          </div>

          {saveError && <p className="mt-2 text-[12px] text-fault">{saveError}</p>}
          {!ready && <p className="mt-2 text-[12px] text-ink-soft">Add a company, title and URL before saving.</p>}

          {duplicate ? (
              <Duplicate
                  notice={duplicate}
                  saving={saving}
                  onConfirm={() => void save(true)}
                  onCancel={props.onDismissDuplicate}
              />
          ) : (
              <button
                  type="button"
                  disabled={!ready || saving}
                  onClick={() => void save()}
                  className="mt-2 w-full cursor-pointer rounded-sm bg-ink px-3 py-2 text-[13px] font-semibold text-paper disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
              >
                {saving ? savingLabel : saveLabel}
              </button>
          )}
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
            className="w-full border-b border-transparent bg-transparent py-0.5 font-ledger hover:border-rule focus-visible:outline-none"
        />
      </label>
  );
}

/**
 * The duplicate warning. It replaces the Save button rather than sitting above
 * it, so the decision is unmissable — and both ways out are one click, because
 * the user is the one who knows whether this is the same job.
 */
function Duplicate({
                     notice,
                     saving,
                     onConfirm,
                     onCancel,
                   }: {
  notice: DuplicateNotice;
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  // Most specific true statement first: the same job found elsewhere, then the
  // same job, then simply this company again.
  const listed = notice.likelySame.length > 0 ? notice.likelySame : notice.matches;
  const headline =
      notice.crossSite.length > 0
          ? `You already saved this job from another site.`
          : notice.likelySame.length > 0
              ? `This looks like a job you have already applied to.`
              : `You have applied to ${notice.companyName} before.`;

  return (
      <div className="mt-2 rounded-sm border-l-2 border-pending bg-[#fbf3e4] px-2 py-2 text-[12px] leading-snug">
        <p className="font-semibold">{headline}</p>

        <ul className="mt-1.5 space-y-1">
          {listed.slice(0, 3).map((match) => (
              <li key={match.id} className="border-l border-rule pl-2 font-ledger text-[11px]">
                <span className="block">{match.job_title}</span>
                <span className="block text-ink-soft">
              {match.status} · {formatDate(match.applied_at ?? match.created_at)}
            </span>
                {match.job_url && (
                    <a
                        href={match.job_url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2 hover:text-stamp"
                    >
                      Open the job you saved
                    </a>
                )}
              </li>
          ))}
        </ul>

        {listed.length > 3 && (
            <p className="mt-1 font-ledger text-[11px] text-ink-soft">and {listed.length - 3} more for this company.</p>
        )}

        <div className="mt-2 flex gap-1">
          <button
              type="button"
              disabled={saving}
              onClick={onConfirm}
              className="flex-1 cursor-pointer rounded-sm bg-ink px-2 py-1.5 font-ledger text-[11px] font-semibold text-paper disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
          >
            {saving ? "Working…" : "Continue anyway"}
          </button>
          <button
              type="button"
              disabled={saving}
              onClick={onCancel}
              className="cursor-pointer rounded-sm border border-rule bg-paper-raised px-2 py-1.5 font-ledger text-[11px] hover:border-ink disabled:opacity-40"
          >
            Go back
          </button>
        </div>
      </div>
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

  if (prompt.kind === "confirm") {
    return (
        <div className={shell}>
          <p>
            This looks like <strong>{prompt.cvName}</strong>
            {prompt.lastCompany ? `, last used for ${prompt.lastCompany}` : ""}
            {prompt.lastUsedAt ? ` on ${formatDate(prompt.lastUsedAt)}` : ""}. Is it the same file?
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            <button type="button" className={action} onClick={() => void onResolve({ action: "use-existing", version: prompt.version })}>
              Same file
            </button>
            <button
                type="button"
                className={action}
                onClick={() => (prompt.canUpload ? void onResolve({ action: "new-version", cvId: prompt.cvId }) : onRepick())}
            >
              New version of it
            </button>
            <button
                type="button"
                className={action}
                onClick={() => (prompt.canUpload ? void onResolve({ action: "upload-new" }) : onRepick())}
            >
              A different CV
            </button>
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
          <div className="mt-2 flex gap-1">
            <button
                type="button"
                className={action}
                onClick={() => (prompt.canUpload ? void onResolve({ action: "upload-new" }) : onRepick())}
            >
              Upload it now
            </button>
            <button type="button" className={action} onClick={() => void onResolve({ action: "skip" })}>
              Skip and pick below
            </button>
          </div>
        </div>
    );
  }

  return (
      <div className={shell}>
        <p>
          This looks like a new version of <strong>{prompt.cvName}</strong>, but this page would not let us read the
          file. Choose it again to save the version, or pick a CV below.
        </p>
        <div className="mt-2 flex gap-1">
          <button type="button" className={action} onClick={onRepick}>
            Choose the file again
          </button>
          <button type="button" className={action} onClick={() => void onResolve({ action: "skip" })}>
            Skip
          </button>
        </div>
      </div>
  );
}