import { z } from "zod";
import { ApiError, decodeResponse } from "./api-client";
import { adminStatusSchema, enrollmentStartSchema, grantSchema } from "./types";

export type AdminAction = "check" | "enable" | "disable" | "enrollment/confirm" | "enrollment/cancel";
export class AdminApi {
  #csrf: string | null = null;
  #controllers = new Set<AbortController>();
  constructor(private transport: typeof fetch = (input, init) => fetch(input, init)) {}
  clear() { this.#csrf = null; for (const controller of this.#controllers) controller.abort(); this.#controllers.clear(); }
  private async request<T>(path: string, schema: z.ZodType<T>, body?: object) {
    if (body && !this.#csrf) throw new ApiError("AUTH_REQUIRED");
    const controller = new AbortController(); this.#controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await this.transport(`/api/admin/telegram/${path}`, { method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
        headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json", "X-SKM-CSRF": this.#csrf! } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const result = await decodeResponse(response, schema);
      if (controller.signal.aborted) throw new DOMException("Request superseded", "AbortError");
      return result;
    } catch (error) { if (controller.signal.aborted) throw new DOMException("Request superseded", "AbortError"); if (error instanceof ApiError) throw error; throw new ApiError("UNAVAILABLE"); }
    finally { clearTimeout(timeout); this.#controllers.delete(controller); }
  }
  async status() { const result = await this.request("status", adminStatusSchema); this.#csrf = result.data.csrf_token; return result; }
  async action(action: AdminAction, expected_generation: string, candidate?: { enrollment_id: string; candidate_user_id?: string; candidate_chat_id?: string }) {
    const result = await this.request(action, adminStatusSchema, { expected_generation, ...candidate }); this.#csrf = result.data.csrf_token; return result;
  }
  grant(expected_generation: string) { return this.request("provision-grants", grantSchema, { expected_generation }); }
  async start(expected_generation: string) { const result = await this.request("enrollment/start", enrollmentStartSchema, { expected_generation }); this.#csrf = result.data.status.csrf_token; return result; }
}
