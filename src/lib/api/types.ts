/**
 * Wire types. These mirror the `json:"..."` tags on the Go handlers exactly,
 * the same contract the dashboard's src/lib/api/types.ts encodes. If a field
 * name here is not in a Go struct tag, it is a bug here, not a gap there.
 */

export const APPLICATION_STATUSES = [
  "Saved",
  "In Progress",
  "Applied",
  "Acknowledged",
  "In Review",
  "Interview Scheduled",
  "Interviewing",
  "Offer Received",
  "Accepted",
  "Rejected",
  "Withdrawn",
  "Ghost",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface CVVersion {
  id: string;
  cv_id: string;
  sha256_hash: string;
  file_size_bytes: number;
  original_filename: string;
  uploaded_at: string;
}

export interface CV {
  id: string;
  name: string;
  tag: string | null;
  created_at: string;
  updated_at: string;
  versions?: CVVersion[];
}

export interface ListCVsResponse {
  cvs: CV[];
}

export interface UploadCVResponse {
  cv: CV;
  version: CVVersion;
  already_existed: boolean;
}

/** cvs.MatchOutcome — the four terminal outcomes of Flow 3. */
export type MatchOutcome = "matched" | "new_version" | "needs_confirmation" | "unknown";

export interface MatchConfirmation {
  cv_name: string;
  last_used_at: string | null;
  last_company: string | null;
}

/**
 * POST /cvs/match. The endpoint never writes: `new_version` and `unknown` are
 * instructions to follow up with POST /cvs.
 */
export interface MatchResponse {
  outcome: MatchOutcome;
  matched_by?: "hash" | "filename_and_size";
  cv?: CV;
  version?: CVVersion;
  confirmation?: MatchConfirmation;
}

export interface Application {
  id: string;
  company_name: string;
  job_title: string;
  job_description: string;
  job_url: string;
  site_id: string;
  cv_version_id: string | null;
  status: ApplicationStatus;
  ai_score: number | null;
  ai_score_explanation: string | null;
  applied_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Body of POST /applications. site_id is omitted — the backend derives it from job_url. */
export interface CreateApplicationBody {
  company_name: string;
  job_title: string;
  job_description: string;
  job_url: string;
  cv_version_id?: string | null;
  status: ApplicationStatus;
  applied_at?: string | null;
  cover_letter_text?: string | null;
  note?: string | null;
}

/**
 * applications.DuplicateWarning. Three widening circles: `likely_same_job` is
 * this same posting, `cross_site` is that same posting saved from a different
 * site, and `matches` is everything on record for the company.
 */
export interface DuplicateWarning {
  company_name: string;
  job_title?: string;
  matches: Application[];
  likely_same_job?: Application[];
  cross_site?: Application[];
}

export interface CreateApplicationResponse {
  application: Application;
  duplicate_warning?: DuplicateWarning;
  follow_up_due_at?: string;
}

/** GET /applications/check-duplicate. `duplicate: false` means nothing to say. */
export interface CheckDuplicateResponse {
  duplicate: boolean;
  company_name?: string;
  job_title?: string;
  matches: Application[];
  likely_same_job?: Application[];
  cross_site?: Application[];
}

/**
 * Body of PATCH /applications/{id}/complete — Flow 2, step 29. Every field is
 * optional: "Mark as Complete" with nothing attached still means it was sent.
 */
export interface CompleteApplicationBody {
  cv_version_id?: string | null;
  cover_letter_text?: string | null;
  note?: string | null;
  completed_at?: string | null;
}

export interface CompleteApplicationResponse {
  application: Application;
  follow_up_due_at?: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}