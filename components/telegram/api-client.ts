import { z } from "zod";
import { cancelSchema, detailSchema, errorMessages, exchangeSchema, historySchema, jobSchema, launchSchema, listSchema, logoutSchema, previewSchema, readSchema, sessionSchema, type Envelope, type RequestView } from "./types";
import { RequestEpoch } from "./ui-state";

export class ApiError extends Error {
  constructor(public code: string, public requestId = "", public lockedUntil?: string, public retryAfter?: number) {
    super(errorMessages[code] ?? errorMessages.UNAVAILABLE); this.name = "ApiError";
  }
}
export async function decodeResponse<T>(response: Response, schema: z.ZodType<T>): Promise<Envelope<T>> {
  let value: unknown;
  try { value = await response.json(); } catch { throw new ApiError("UNAVAILABLE"); }
  const common = z.object({ request_id: z.string().uuid(), server_time: z.string().datetime({ offset: true }) });
  if (!response.ok) {
    const failure = common.extend({ ok: z.literal(false), error: z.object({ code: z.string().max(100), locked_until: z.string().datetime({ offset: true }).optional(), retry_after_seconds: z.number().nonnegative().optional() }) }).safeParse(value);
    if (!failure.success) throw new ApiError(response.status === 401 ? "AUTH_REQUIRED" : "UNAVAILABLE");
    throw new ApiError(failure.data.error.code, failure.data.request_id, failure.data.error.locked_until, failure.data.error.retry_after_seconds);
  }
  const success = common.extend({ ok: z.literal(true), data: schema, auth_expires_at: z.string().datetime({ offset: true }).optional() }).safeParse(value);
  if (!success.success) throw new ApiError("UNAVAILABLE");
  return success.data as Envelope<T>;
}
function segment(id: string) {
  if (!/^(?:\d{1,40}|[0-9a-f-]{36})$/i.test(id)) throw new ApiError("VALIDATION_ERROR");
  return encodeURIComponent(id);
}
export class MiniApi {
  #bearer: string | null = null;
  #requests = new Set<AbortController>();
  #epoch = new RequestEpoch();
  constructor(private transport: typeof fetch = (input, init) => fetch(input, init)) {}
  setBearer(value: string) { this.invalidate(); this.#bearer = value; }
  invalidate(clear = true) { this.#epoch.advance(); for (const c of this.#requests) c.abort(); this.#requests.clear(); if (clear) this.#bearer = null; }
  async send<T>(path: string, schema: z.ZodType<T>, body?: object, authenticated = true, signal?: AbortSignal): Promise<Envelope<T>> {
    if (!/^\/(?:launch|exchange|session|requests(?:\/|\?)?|replies\/|logout)/.test(path) || path.includes("..")) throw new ApiError("FORBIDDEN");
    if (authenticated && !this.#bearer) throw new ApiError("AUTH_REQUIRED");
    const epoch = this.#epoch.capture(); const controller = new AbortController(); this.#requests.add(controller);
    const abort = () => controller.abort(); signal?.addEventListener("abort", abort, { once: true }); if (signal?.aborted) abort();
    const timer = setTimeout(abort, 15000);
    try {
      const response = await this.transport(`/api/telegram${path}`, { method: body === undefined ? "GET" : "POST", cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
        headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(authenticated ? { Authorization: `Bearer ${this.#bearer}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const decoded = await decodeResponse(response, schema);
      if (!this.#epoch.current(epoch) || controller.signal.aborted) throw new DOMException("Request superseded", "AbortError");
      return decoded;
    } catch (error) {
      if (!this.#epoch.current(epoch) || signal?.aborted) throw new DOMException("Request superseded", "AbortError");
      if (error instanceof ApiError) throw error;
      throw new ApiError("UNAVAILABLE");
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); this.#requests.delete(controller); }
  }
  launch(initData: string, client_nonce: string) { return this.send("/launch", launchSchema, { initData, client_nonce }, false); }
  exchange(input: { initData: string; client_nonce: string; launch_id: string; launch_nonce: string }) { return this.send("/exchange", exchangeSchema, input, false); }
  session() { return this.send("/session", sessionSchema); }
  list(view: RequestView, cursor?: string | null, signal?: AbortSignal) {
    const q = new URLSearchParams({ view, limit: "25" }); if (cursor) q.set("cursor", cursor);
    return this.send(`/requests?${q}`, listSchema, undefined, true, signal);
  }
  detail(id: string, signal?: AbortSignal) { return this.send(`/requests/${segment(id)}`, detailSchema, undefined, true, signal); }
  history(id: string, cursor: string, signal?: AbortSignal) { return this.send(`/requests/${segment(id)}/history?${new URLSearchParams({ cursor })}`, historySchema, undefined, true, signal); }
  read(id: string, view_receipt: string) { return this.send(`/requests/${segment(id)}/read`, readSchema, { view_receipt }); }
  preview(id: string, body: string, expected_version: string, idempotency_key: string) { return this.send(`/requests/${segment(id)}/reply/preview`, previewSchema, { body, expected_version, idempotency_key }); }
  confirm(draft: string, expected_version: string, idempotency_key: string) { return this.send(`/replies/${segment(draft)}/confirm`, jobSchema, { expected_version, idempotency_key }); }
  cancel(id: string) { return this.send(`/replies/${segment(id)}/cancel`, cancelSchema, {}); }
  job(id: string) { return this.send(`/replies/${segment(id)}`, jobSchema); }
  logout() { return this.send("/logout", logoutSchema, {}); }
}
