"use client";
import { useRef, useState } from "react";
import { Eye, PenLine } from "lucide-react";
import { useSession } from "./session-provider";
import { ApiError } from "./api-client";
import { operationKey, validBody } from "./ui-state";
import type { RequestDetail, ReplyPreview as Preview, ReplyJob } from "./types";
import { ReplyPreview } from "./reply-preview";
import { ReplyStatus } from "./reply-status";
import styles from "@/app/telegram/telegram.module.css";

export function ReplyComposer({ request, onChanged }: { request: RequestDetail["request"]; onChanged: () => void }) {
  const { api, fail } = useSession();
  const [body, setBody] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null); const [job, setJob] = useState<ReplyJob | null>(null);
  const [pending, setPending] = useState<{ body: string; version: string; key: string } | null>(null);
  const inFlight = useRef(false);
  async function prepare() {
    if (inFlight.current || !validBody(body)) return;
    // A lost response keeps this exact immutable operation; no new idempotency key on retry.
    const operation = pending ?? { body, version: request.content_version, key: operationKey() };
    setPending(operation); inFlight.current = true; setBusy(true); setError("");
    try { const result = await api.preview(request.id, operation.body, operation.version, operation.key); setPreview(result.data); }
    catch (error) { fail(error); if (error instanceof ApiError && ["VALIDATION_ERROR", "VERSION_CONFLICT", "CONFLICT", "IDEMPOTENCY_CONFLICT"].includes(error.code)) setPending(null); setError(error instanceof ApiError ? error.message : "Предпросмотр недоступен."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  function edited() { setPreview(null); setPending(null); setError(""); }
  return <section className={styles.composer} aria-label="Ответ клиенту">
    <div className={styles.inlineHeading}><h3><PenLine size={18} />Ответ клиенту</h3><span>От СКМ</span></div>
    {job && <ReplyStatus initial={job} onChanged={onChanged} />}
    {!job && <>
      <label htmlFor={`reply-${request.id}`}>Текст письма</label>
      <textarea id={`reply-${request.id}`} value={body} onChange={event => { setBody(event.target.value); setError(""); }} readOnly={busy || !!pending} rows={6} placeholder="Здравствуйте! Спасибо за обращение…" aria-describedby={`reply-hint-${request.id}`} />
      <div className={styles.composerMeta}><p id={`reply-hint-${request.id}`}>До 12 000 символов. Адрес получателя и текст проверяются перед отправкой.</p><span>{Array.from(body).length.toLocaleString("ru-RU")} / 12 000</span></div>
      {body && !validBody(body) && <p className={styles.error}>Введите непустой текст до 12 000 символов и 48 КБ.</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}><button className={styles.primary} onClick={() => void prepare()} disabled={busy || !validBody(body)}><Eye size={18} />{busy ? "Готовим предпросмотр…" : pending && !preview ? "Повторить тот же предпросмотр" : "Предпросмотр"}</button></div>
      {pending && !preview && !busy && <p className={styles.hint}>Текст зафиксирован для безопасного повторения операции. Если результат запроса потерялся, повторите его этой же кнопкой.</p>}
    </>}
    {preview && <ReplyPreview preview={preview} onCancel={edited} onConfirmed={result => { setJob(result); setPreview(null); setBody(""); setPending(null); onChanged(); }} />}
  </section>;
}
