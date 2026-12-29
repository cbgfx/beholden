import { trimTrailingSlash } from "../domain/url";
type MetaEnv = ImportMeta & { env?: Record<string, unknown> };


function configuredApiOrigin() {
  const raw = String((import.meta as MetaEnv).env?.VITE_API_ORIGIN ?? "").trim();
  if (!raw) return "";
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid VITE_API_ORIGIN");
  }
  return trimTrailingSlash(url.toString());
}

const API_ORIGIN = configuredApiOrigin();
export const AUTH_INVALID_EVENT = "beholden:auth-invalid";
export const CSRF_STORAGE_KEY = "beholden_csrf";

function resolveApiPath(path: string) {
  if (path.startsWith("/") && !path.startsWith("//") && !/[\t\n\r\\]/.test(path)) return API_ORIGIN + path;
  const base = API_ORIGIN || window.location.href;
  const target = new URL(path, base);
  if (target.origin !== new URL(base).origin || target.username || target.password) {
    throw new Error("Request outside the configured installation.");
  }
  return target.href;
}

export function resolveAssetUrl(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  if (/^(?:https?:)?\/\//i.test(pathOrUrl)) {
    // Uploaded assets belong to this installation, even when a saved URL names a retired service.
    try {
      const parsed = new URL(pathOrUrl, window.location.href);
      if (/^\/(?:campaign|player|character|binder-mortal|binder-deity)-images\//.test(parsed.pathname)) {
        return resolveAssetUrl(`${parsed.pathname}${parsed.search}${parsed.hash}`);
      }
    } catch { /* Preserve unrelated external URLs. */ }
    return pathOrUrl;
  }
  if (/^(?:data|blob):/i.test(pathOrUrl)) return pathOrUrl;
  if (API_ORIGIN && pathOrUrl.startsWith("/")) return `${API_ORIGIN}${pathOrUrl}`;
  return pathOrUrl;
}

/** An `Error` from a non-OK API response, carrying the HTTP status and any `code` from the body. */
interface ApiError extends Error {
  status?: number;
  code?: string;
}

/** Try to pull a human-readable message out of a non-OK response body. */
function htmlResponseError(res: Response, path: string, init?: RequestInit): ApiError {
  const method = (init?.method ?? "GET").toUpperCase();
  const endpoint = path.split("?", 1)[0];
  return Object.assign(new Error(`Server returned HTML instead of JSON (HTTP ${res.status}; ${method} ${endpoint}). Keep your draft open. The running API or proxy must be checked.`),
    { status: res.status, code: "unexpected-api-response" });
}

async function apiError(res: Response, path: string, init?: RequestInit): Promise<ApiError> {
  const contentType = res.headers.get("content-type") ?? "";
  const retryAfter = Number(res.headers.get("retry-after"));
  const retryText = Number.isFinite(retryAfter) && retryAfter > 0
    ? ` Please wait ${Math.ceil(retryAfter)} seconds and try again.`
    : "";

  // Every path stamps the HTTP status (and a body `code`, when present) onto the
  // returned Error so callers can branch on e.g. a 409 conflict.
  let code: string | undefined;
  const finish = (error: Error): ApiError =>
    Object.assign(error, { status: res.status, ...(code ? { code } : {}) });

  try {
    if (!contentType.includes("application/json")) {
      const text = (await res.text()).trim();
      if (text) {
        if (text.startsWith("<!DOCTYPE") || text.startsWith("<html")) {
          return finish(htmlResponseError(res, path, init));
        }
        return finish(new Error(text.slice(0, 200)));
      }
      return finish(new Error(`${res.status} ${res.statusText}`));
    }

    const body = (await res.json()) as unknown;
    const b = body as Record<string, unknown>;
    if (typeof b.code === "string") code = b.code;
    const issues = b.issues as Array<{ path: string; message: string }> | undefined;
    if (Array.isArray(issues) && issues.length > 0) {
      const first = issues[0];
      const label = first.path ? `${first.path}: ${first.message}` : first.message;
      return finish(new Error(label));
    }
    if (b.error === "rate_limited") {
      return finish(new Error(`Too many requests.${retryText}`));
    }
    const msg = b.message ?? b.error;
    if (msg) return finish(new Error(String(msg)));
  } catch {
    // Ignore JSON parse errors and fall through to status text.
  }
  if (res.status === 429) return finish(new Error(`Too many requests.${retryText}`));
  return finish(new Error(`${res.status} ${res.statusText}`));
}

// Every request rides on the HttpOnly session cookie (credentials: "include"). Writes add the CSRF
// proof the server handed out at sign-in; there is no Authorization header any more.
function readOnly(init?: RequestInit) {
  return ["GET", "HEAD", "OPTIONS"].includes((init?.method ?? "GET").toUpperCase());
}

function mergeInit(init: RequestInit | undefined, sessionProof: string | null): RequestInit {
  const csrf = readOnly(init) ? null : sessionProof;
  const headers = new Headers(init?.headers);
  if (csrf && !headers.has("X-Beholden-CSRF")) headers.set("X-Beholden-CSRF", csrf);
  return {
    ...init,
    credentials: "include",
    redirect: "error",
    headers,
  };
}

/** Raw fetch helper without auth header injection. Used by AuthContext for login/me. */
export async function apiRaw<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(resolveApiPath(path), { credentials: "include", ...init, redirect: "error" });
  if (!res.ok) {
    const error = await apiError(res, path, init);
    Object.assign(error, { status: res.status });
    throw error;
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    const text = (await res.text()).trim();
    if (text.startsWith("<!DOCTYPE") || text.startsWith("<html")) {
      throw htmlResponseError(res, path, init);
    }
    throw new Error(text || "Server returned a non-JSON response.");
  }
  return (await res.json()) as T;
}

async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  const sessionProof = localStorage.getItem(CSRF_STORAGE_KEY);
  const url = resolveApiPath(path);
  const merged = mergeInit(init, sessionProof);
  // Stay on the configured installation. A failed read must not probe another local service.
  let response: Response;
  try { response = await fetch(url, merged); }
  catch (cause) {
    if (merged.signal?.aborted || readOnly(merged)) throw cause;
    throw Object.assign(new Error("The server's reply was lost. Your change may have saved. Reload and check before trying again.", { cause }), { code: "save-outcome-unknown" });
  }
  if (!response.ok) {
    if (response.status === 401 && localStorage.getItem(CSRF_STORAGE_KEY) === sessionProof && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new Event(AUTH_INVALID_EVENT));
    }
    throw await apiError(response, path, init);
  }
  return response;
}

export const SAVE_FEEDBACK_EVENT = "beholden:save-feedback";
export type SaveFeedback = { id: number; path: string; phase: "saving" | "saved" | "failed"; message?: string };
let saveSequence = 0;
function sendSaveFeedback(detail: SaveFeedback) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") window.dispatchEvent(new CustomEvent(SAVE_FEEDBACK_EVENT, { detail }));
}
async function trackSave<T>(path: string, init: RequestInit | undefined, read: (response: Response) => Promise<T>): Promise<T> {
  const mutation = !readOnly(init) && !/\/(?:lookup|search|exists)(?:\?|$)/.test(path);
  const id = mutation ? ++saveSequence : null;
  if (id !== null) sendSaveFeedback({ id, path, phase: "saving" });
  try {
    const response = await fetchApi(path, init);
    if (response.headers.get("content-type")?.includes("text/html")) throw htmlResponseError(response, path, init);
    const result = await read(response);
    if (id !== null) sendSaveFeedback({ id, path, phase: "saved" });
    return result;
  } catch (cause) {
    if (id !== null) sendSaveFeedback({ id, path, phase: "failed", message: cause instanceof Error ? cause.message : "Unable to save." });
    throw cause;
  }
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return trackSave(path, init, response => response.json() as Promise<T>);
}

const inFlightReads = new Map<string, Promise<unknown>>();

/** Shares identical authenticated GETs while they are in flight. Mutations and abortable reads stay independent. */
export function apiCoalesced<T>(path: string): Promise<T> {
  const key = JSON.stringify([localStorage.getItem(CSRF_STORAGE_KEY), path]);
  const existing = inFlightReads.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const request = api<T>(path).finally(() => {
    if (inFlightReads.get(key) === request) inFlightReads.delete(key);
  });
  inFlightReads.set(key, request);
  return request;
}

/** Authenticated binary download using the same safe-read transport policy. */
export async function apiBlob(path: string, init?: RequestInit): Promise<Blob> {
  return trackSave(path, init, response => response.blob());
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
