import { ApiError, NetworkError } from "./errors";
import { describeAuthFailure } from "./auth-errors";
import { getConfig, isConfigured } from "../config";
import type {
  Application,
  CheckDuplicateResponse,
  CompleteApplicationBody,
  CompleteApplicationResponse,
  CreateApplicationBody,
  CreateApplicationResponse,
  ListCVsResponse,
  MatchResponse,
  UploadCVResponse,
} from "./types";

/**
 * The backend client. Runs in the background worker only: extension-origin
 * requests with host permissions are not subject to the page's CORS rules, and
 * the Go API's CORSAllowedOrigins therefore does not need to list LinkedIn.
 */

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const config = await getConfig();
  if (!isConfigured(config)) {
    throw new ApiError(0, "not_configured", "Add your API key in the ApplyMind toolbar popup.");
  }

  const headers: Record<string, string> = { Authorization: `Bearer ${config.apiKey}` };
  let payload: BodyInit | undefined;

  if (options.formData) {
    // Let fetch set the multipart boundary.
    payload = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${config.apiBaseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: payload,
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    throw await readError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

async function readError(response: Response): Promise<ApiError> {
  let code = "unknown_error";
  let message = `Request failed with status ${response.status}`;
  try {
    const parsed = (await response.json()) as { error?: { code?: string; message?: string } };
    if (parsed?.error?.code) code = parsed.error.code;
    if (parsed?.error?.message) message = parsed.error.message;
  } catch {
    // A gateway error page rather than the JSON envelope — keep the defaults.
  }

  // Only reached once the response has actually come back with a status, so
  // this can never mistake a dropped connection (NetworkError, thrown above
  // in the fetch try/catch) for a revoked token. A 401/403 here is always the
  // backend answering, not the request failing to reach it.
  message = describeAuthFailure(response.status, message);

  return new ApiError(response.status, code, message);
}

/**
 * POST /cvs/match — Flow 3. sha256_hash is omitted when the browser could not
 * read the file content (Decision 1 = NO); file_size_bytes when size was
 * unavailable. Never writes.
 */
export function matchCV(query: {
  sha256_hash?: string;
  filename: string;
  file_size_bytes?: number;
}): Promise<MatchResponse> {
  return request<MatchResponse>("/cvs/match", {
    method: "POST",
    body: {
      sha256_hash: query.sha256_hash ?? "",
      filename: query.filename,
      file_size_bytes: query.file_size_bytes ?? null,
    },
  });
}

export function listCVs(): Promise<ListCVsResponse> {
  return request<ListCVsResponse>("/cvs");
}

/**
 * POST /cvs (multipart). cvId attaches the file as a new version of an existing
 * group — that is Flow 3 Terminal Outcome 2. Without it a new group is created,
 * which is Outcome 4's "upload now".
 */
export function uploadCV(file: File, cvId?: string): Promise<UploadCVResponse> {
  const form = new FormData();
  form.append("file", file, file.name);
  if (cvId) form.append("cv_id", cvId);
  return request<UploadCVResponse>("/cvs", { method: "POST", formData: form });
}

/** POST /applications — Flow 1, step 17. */
export function createApplication(body: CreateApplicationBody): Promise<CreateApplicationResponse> {
  return request<CreateApplicationResponse>("/applications", { method: "POST", body });
}

/**
 * GET /applications/check-duplicate — the pre-flight the sidebar runs before
 * saving, so a warning can be shown while cancelling is still free.
 *
 * The title sharpens the answer from "you have applied to this company" to "you
 * may have applied to this job", and the job URL is what lets the backend tell
 * whether a match came from a different site.
 */
export function checkDuplicate(query: {
  company: string;
  title?: string;
  jobUrl?: string;
}): Promise<CheckDuplicateResponse> {
  const params = new URLSearchParams({ company: query.company });
  if (query.title) params.set("title", query.title);
  if (query.jobUrl) params.set("job_url", query.jobUrl);
  return request<CheckDuplicateResponse>(`/applications/check-duplicate?${params.toString()}`);
}

/** PATCH /applications/{id}/complete — Flow 2, step 29. */
export function completeApplication(
    applicationId: string,
    body: CompleteApplicationBody,
): Promise<CompleteApplicationResponse> {
  return request<CompleteApplicationResponse>(`/applications/${applicationId}/complete`, {
    method: "PATCH",
    body,
  });
}

/**
 * GET /applications?q=… — used to recover the application behind a 409.
 *
 * The backend enforces unique(site_id, job_url), so re-applying to a posting
 * that is already on record is rejected rather than duplicated. That is correct,
 * but it leaves the extension without the id it needs to carry tracking across
 * to the company's site. Searching for the posting gives that id back.
 *
 * The search matches company name or job title, so the result is filtered by
 * exact job_url here — that is the field the constraint actually keyed on.
 */
export async function findApplicationByJobURL(query: {
  jobUrl: string;
  company: string;
}): Promise<Application | null> {
  const params = new URLSearchParams({ q: query.company, limit: "50" });
  const { applications } = await request<{ applications: Application[] }>(
      `/applications?${params.toString()}`,
  );
  return applications.find((application) => application.job_url === query.jobUrl) ?? null;
}

/** PUT /applications/{id} — captured job data and CV version. Never moves status. */
export function updateApplication(
    applicationId: string,
    body: {
      company_name: string;
      job_title: string;
      job_description: string;
      job_url: string;
      cv_version_id?: string | null;
    },
): Promise<Application> {
  return request<Application>(`/applications/${applicationId}`, { method: "PUT", body });
}

/** POST /applications/{id}/coverletter with a JSON body — kind = text. */
export function saveCoverLetterText(applicationId: string, bodyText: string): Promise<unknown> {
  return request(`/applications/${applicationId}/coverletter`, {
    method: "POST",
    body: { body_text: bodyText },
  });
}

/** POST /applications/{id}/coverletter as multipart — kind = file. */
export function saveCoverLetterFile(applicationId: string, file: File): Promise<unknown> {
  const form = new FormData();
  form.append("file", file, file.name);
  return request(`/applications/${applicationId}/coverletter`, { method: "POST", formData: form });
}