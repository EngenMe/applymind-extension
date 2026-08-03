/** An error the backend described in its `{"error": {...}}` envelope. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/**
 * A request that never reached the backend — no network, DNS failure, the
 * service worker going down mid-flight. This is the only class of failure the
 * offline queue retries; a 4xx would fail again identically.
 */
export class NetworkError extends Error {
  constructor(message = "the backend could not be reached") {
    super(message);
    this.name = "NetworkError";
  }
}

/** Plain object form, so an error survives extension message passing. */
export interface SerialisedError {
  kind: "api" | "network" | "unknown";
  status?: number;
  code?: string;
  message: string;
}

export function serialiseError(error: unknown): SerialisedError {
  if (error instanceof ApiError) {
    return { kind: "api", status: error.status, code: error.code, message: error.message };
  }
  if (error instanceof NetworkError) {
    return { kind: "network", message: error.message };
  }
  return { kind: "unknown", message: error instanceof Error ? error.message : String(error) };
}

/** True when retrying the identical request could plausibly succeed later. */
export function isRetryable(error: SerialisedError): boolean {
  if (error.kind === "network") return true;
  if (error.kind === "api" && error.status !== undefined) {
    return error.status === 429 || error.status >= 500;
  }
  return false;
}
