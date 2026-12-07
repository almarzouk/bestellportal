/** Fehler im Format RFC 9457 (application/problem+json) */
export class ApiError extends Error {
  status: number;
  code: string;
  errors: { path: string; message: string }[];
  constructor(p: { status: number; title?: string; detail?: string; code?: string; errors?: { path: string; message: string }[] }) {
    super(p.detail || p.title || `HTTP ${p.status}`);
    this.status = p.status;
    this.code = p.code ?? "unknown";
    this.errors = p.errors ?? [];
  }
  get demoReadOnly() {
    return this.code === "demo-read-only";
  }
  get forbidden() {
    return this.status === 403 && !this.demoReadOnly;
  }
}

export const API_BASE = "/api/v1";

export type Query = Record<string, string | number | boolean | undefined | null>;

export function withQuery(path: string, q?: Query) {
  if (!q) return path;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `${path}${path.includes("?") ? "&" : "?"}${s}` : path;
}

let refreshing: Promise<boolean> | null = null;
function refreshSession() {
  refreshing ??= fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "same-origin" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  idempotencyKey?: string;
}

/** Anfrage an die BestellPortal-API mit Cookie-Anmeldung und einem stillen Token-Refresh. */
export async function api<T = unknown>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const res = await fetch(API_BASE + withQuery(path, opts.query), {
    method,
    headers,
    credentials: "same-origin",
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && !retried && !path.startsWith("/auth/")) {
    if (await refreshSession()) return api<T>(path, opts, true);
  }
  if (!res.ok) {
    const p = await res.json().catch(() => ({ status: res.status }));
    throw new ApiError({ ...p, status: res.status });
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

/** Downloads (PDF, XML, CSV) laufen direkt über den Browser, Cookies werden mitgeschickt. */
export const fileUrl = (path: string) => API_BASE + path;

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
