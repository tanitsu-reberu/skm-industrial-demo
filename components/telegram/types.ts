import { z } from "zod";

const decimal = z.string().regex(/^\d+$/).max(40);
const time = z.string().datetime({ offset: true });
const opaque = z.string().min(1).max(2048);
export const viewSchema = z.enum(["new", "read", "answered"]);
export type RequestView = z.infer<typeof viewSchema>;
export const viewLabels: Record<RequestView, string> = { new: "Новые", read: "Прочитано", answered: "Отвечено" };
export const botSchema = z.object({ username: z.string().regex(/^[A-Za-z0-9_]{5,32}$/), url: z.string().url() });
export type BotIdentity = z.infer<typeof botSchema>;
export const summarySchema = z.object({
  id: decimal, public_number: decimal.optional(), is_test: z.boolean().optional(), name: z.string().max(500), created_at: time, last_activity_at: time,
  status: z.enum(["new", "in_progress", "processed"]), view: viewSchema,
  activity_seq: decimal, read_through_seq: decimal, answered_through_seq: decimal, content_version: decimal,
});
export type RequestSummary = z.infer<typeof summarySchema>;
export const messageSchema = z.object({
  id: z.string().max(100), direction: z.enum(["inbound", "outbound", "system"]),
  source: z.enum(["contact_form", "company_reply", "imap_inbound", "imap_sent", "system"]),
  body: z.string().max(48000), created_at: time,
  state: z.enum(["received", "smtp_confirmed", "sent_observed", "uncertain", "system"]),
  provenance: z.enum(["contact_form", "smtp_acceptance", "mailbox_observation", "own_archive", "system"]),
});
export type ThreadMessage = z.infer<typeof messageSchema>;
export const historySchema = z.object({ items: z.array(messageSchema).max(25), next_cursor: opaque.nullable() });
export type HistoryPage = z.infer<typeof historySchema>;
export const listSchema = z.object({ items: z.array(summarySchema).max(25), counts: z.object({ new: z.number().int().nonnegative(), read: z.number().int().nonnegative(), answered: z.number().int().nonnegative() }), next_cursor: opaque.nullable() });
export const detailSchema = z.object({
  request: summarySchema.extend({ phone: z.string().max(100), email: z.string().max(320).nullable(), comment: z.string().max(48000), reply_available: z.boolean() }),
  history: historySchema, view_receipt: opaque, view_receipt_expires_at: time,
});
export type RequestDetail = z.infer<typeof detailSchema>;
export const previewSchema = z.object({
  draft_id: z.string().uuid(), request_id: decimal, from: z.literal("i@ooo-skmoscow.ru"), reply_to: z.literal("i@ooo-skmoscow.ru"),
  to: z.string().max(320), body: z.string().max(48000), expected_version: decimal, expires_at: time,
  duplicate_risk: z.boolean(), retry_of_job_id: z.string().uuid().nullable(),
});
export type ReplyPreview = z.infer<typeof previewSchema>;
export const jobSchema = z.object({
  job_id: z.string().uuid(), request_id: decimal,
  state: z.enum(["draft", "queued", "claimed", "dispatching", "retry_wait", "failed", "smtp_confirmed", "uncertain", "needs_review", "cancelled"]),
  created_at: time, updated_at: time, next_attempt_at: time.nullable(), error_code: z.string().max(100).nullable(),
  smtp_confirmed_at: time.nullable(), cancellable: z.boolean(), duplicate_risk: z.boolean(),
});
export type ReplyJob = z.infer<typeof jobSchema>;
export const cancelSchema = z.object({ result: z.enum(["cancelled", "already_final", "cannot_recall"]), job: jobSchema.nullable() });
export const sessionSchema = z.object({ lifecycle: z.literal("active"), auth_expires_at: time, server_time: time });
export const launchSchema = z.object({ launch_id: z.string().uuid(), launch_nonce: opaque, expires_at: time, auth_expires_at: time });
export const exchangeSchema = z.object({ bearer: z.string().regex(/^[A-Za-z0-9_-]{43}$/), auth_expires_at: time });
export const readSchema = z.object({ id: decimal, read_through_seq: decimal, activity_seq: decimal, view: viewSchema });
export const logoutSchema = z.object({ revoked: z.literal(true) });
export type Envelope<T> = { ok: true; request_id: string; server_time: string; data: T; auth_expires_at?: string };

export const enrollmentSchema = z.object({
  enrollment_id: z.string().uuid(), expires_at: time,
  candidate: z.object({ user_id: decimal, chat_id: decimal, display_name: z.string().max(500).nullable(), username: z.string().max(100).nullable(), bot_confirmed: z.boolean() }).nullable(),
});
const positiveGeneration = z.string().refine(value => /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807"));
const publicKey = z.string().max(200).regex(/^ssh-ed25519 [A-Za-z0-9+/]{68}$/).refine(value => {
  try {
    const bytes = Uint8Array.from(atob(value.slice(12)), char => char.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    return bytes.length === 51 && view.getUint32(0) === 11 && String.fromCharCode(...bytes.slice(4, 15)) === "ssh-ed25519" && view.getUint32(15) === 32;
  } catch { return false; }
});
export const egressPublicReceiptSchema = z.object({ installation_id: z.string().uuid(), generation: positiveGeneration, public_key: publicKey, receipt_id: z.string().uuid() });
export const egressStatusSchema = z.object({ mode: z.enum(["direct", "ssh-nl"]), ready: z.boolean(), generation: decimal, pending_generation: positiveGeneration.nullable(), pending_public: egressPublicReceiptSchema.nullable() });
export type EgressStatus = z.infer<typeof egressStatusSchema>;
export function publicEgressReceiptJson(egress?: EgressStatus) {
  if (egress?.mode !== "ssh-nl" || !egress.pending_public || egress.pending_generation !== egress.pending_public.generation) return null;
  const { installation_id, generation, public_key, receipt_id } = egress.pending_public;
  return JSON.stringify({ installation_id, generation, public_key, receipt_id }, null, 2);
}
export const adminStatusSchema = z.object({
  egress: egressStatusSchema.optional(),
  cleanup: z.object({ pending: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), failed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).optional(),
  lifecycle: z.enum(["unconfigured", "disabled", "verified_idle", "enrollment_only", "bound_disabled", "active"]),
  config_generation: decimal, configured: z.boolean(), verified: z.boolean(), enabled: z.boolean(), bot: botSchema.nullable(),
  owner_bound: z.boolean(), owner: z.object({ user_id: decimal, chat_id: decimal }).nullable(), enrollment: enrollmentSchema.nullable(),
  auth_expires_at: time.nullable(), locked_until: time.nullable(),
  readiness: z.object({ ready: z.boolean(), root_key_qualified: z.boolean(), environment_enabled: z.boolean(), worker_available: z.boolean(), mail_ready: z.boolean(), blocking_codes: z.array(z.string().max(100)).max(30) }),
  csrf_token: opaque, csrf_expires_at: time,
});
export type AdminStatus = z.infer<typeof adminStatusSchema>;
export const grantSchema = z.object({ grant: opaque, expires_at: time, request_id: z.string().uuid() });
export type ProvisionGrant = z.infer<typeof grantSchema>;
export const enrollmentStartSchema = z.object({ status: adminStatusSchema, enrollment: enrollmentSchema, start_url: z.string().url() });

export const errorMessages: Record<string, string> = {
  AUTH_REQUIRED: "Откройте бота и выполните вход в его личном чате.", AUTH_EXPIRED: "Сессия истекла. Войдите заново только в боте.",
  LOCKED: "Telegram-доступ временно заблокирован. Дождитесь указанного сервером срока.", FORBIDDEN: "Действие недоступно для этого сеанса.",
  NOT_FOUND: "Заявка или операция больше недоступна.", CONFLICT: "Данные изменились или срок действия истёк. Обновите просмотр.",
  VERSION_CONFLICT: "Получены новые данные. Создайте новый предпросмотр.", STALE_GENERATION: "Настройки изменились. Обновите состояние.",
  IDEMPOTENCY_CONFLICT: "Эта операция уже использована с другими данными. Обновите состояние.",
  VALIDATION_ERROR: "Проверьте данные: ответ должен содержать от 1 до 12 000 символов.", RATE_LIMITED: "Слишком много действий. Подождите и повторите позже.",
  UNAVAILABLE: "Сервис временно недоступен. Повторите проверку или вернитесь в бота.", FEATURE_DISABLED: "Telegram-сервис пока отключён владельцем.",
  ROOT_KEY_UNQUALIFIED: "Настройка ключа приложения ещё не подтверждена владельцем.",
};
export function moscowTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" }).format(new Date(value)) + " МСК";
}
