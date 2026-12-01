"use client";
import { useEffect, useRef, useState } from "react";
import { LogOut, Send, X } from "lucide-react";
import { useSession } from "./session-provider";
import { ApiError } from "./api-client";
import { operationKey } from "./ui-state";
import { moscowTime, type ReplyPreview as Preview, type ReplyJob } from "./types";
import styles from "@/app/telegram/telegram.module.css";

export function ReplyPreview({ preview, onCancel, onConfirmed }: { preview: Preview; onCancel: () => void; onConfirmed: (job: ReplyJob) => void }) {
  const { api, fail, now, logout, beginConfirmation, recordConfirmation, clearConfirmation } = useSession(); const dialog = useRef<HTMLDialogElement | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [riskAccepted, setRiskAccepted] = useState(false);
  const [expired, setExpired] = useState(() => now() >= Date.parse(preview.expires_at));
  const key = useRef<string | null>(null); const inFlight = useRef(false); const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    const el = dialog.current; const previous = document.activeElement as HTMLElement | null;
    el?.showModal(); const timer = setInterval(() => setExpired(now() >= Date.parse(preview.expires_at)), 1000);
    return () => { clearInterval(timer); el?.close(); previous?.focus(); };
  }, [now, preview.expires_at]);
  async function confirm() {
    if (inFlight.current || (expired && !attempted) || (preview.duplicate_risk && !riskAccepted)) return;
    if (!key.current) key.current = operationKey();
    if (!beginConfirmation(preview.draft_id, preview.request_id, preview.expected_version, key.current)) { setError("Сначала восстановите состояние предыдущей отправки в уведомлении над списком заявок."); return; }
    setAttempted(true);
    inFlight.current = true; setBusy(true); setError("");
    try { const result = await api.confirm(preview.draft_id, preview.expected_version, key.current); recordConfirmation(key.current, result.data); onConfirmed(result.data); }
    catch (error) { fail(error); setError(error instanceof ApiError ? error.message : "Ответ сервера не получен. Повторите эту же операцию."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function cancel() {
    if (inFlight.current) return; inFlight.current = true; setBusy(true); setError("");
    try { const result = await api.cancel(preview.draft_id);
      if (result.data.result === "cancelled") { if (key.current) clearConfirmation(key.current); onCancel(); }
      else if (result.data.job) { if (key.current) recordConfirmation(key.current, result.data.job); onConfirmed(result.data.job); }
      else setError("Состояние черновика изменилось. Обновите заявку перед новым ответом.");
    } catch (error) { fail(error); setError(error instanceof ApiError ? error.message : "Отмена пока не подтверждена."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="reply-preview-title" aria-describedby="reply-preview-description" onCancel={event => { event.preventDefault(); if (!busy) void cancel(); }}>
    <div className={styles.dialogHeader}><div><p className={styles.eyebrow}>Проверьте перед отправкой</p><h2 id="reply-preview-title">Предпросмотр письма</h2></div><button className={styles.iconButton} aria-label="Отменить черновик" onClick={() => void cancel()} disabled={busy}><X size={20} /></button></div>
    <p id="reply-preview-description" className={styles.hint}>Это сохранённый сервером текст. Отправка начнётся только после вашего подтверждения.</p>
    <dl className={styles.previewAddresses}><div><dt>От</dt><dd>{preview.from}</dd></div><div><dt>Ответить на</dt><dd>{preview.reply_to}</dd></div><div><dt>Кому</dt><dd>{preview.to}</dd></div></dl>
    <div className={`${styles.previewBody} ${styles.plainText}`} tabIndex={0} role="region" aria-label="Точный текст письма">{preview.body}</div>
    <p className={styles.hint}>Предпросмотр действует до {moscowTime(preview.expires_at)}.</p>
    {preview.duplicate_risk && <div className={styles.warning}><strong>Возможна повторная отправка</strong><p>Результат предыдущей попытки не определён. Клиент мог уже получить письмо. Проверьте историю перед подтверждением.</p><label className={styles.checkbox}><input type="checkbox" checked={riskAccepted} onChange={e => setRiskAccepted(e.target.checked)} disabled={busy} />Я проверил историю и понимаю риск дубликата</label></div>}
    {expired && <p className={styles.warning}>Срок предпросмотра истёк. Новый ответ требует нового предпросмотра. Потерянный результат подтверждения можно только проверить повтором той же операции.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.dialogActions}><button className={styles.secondary} disabled={busy} onClick={() => void cancel()}>Отменить и изменить</button><button className={styles.primary} disabled={busy || (expired && !attempted) || (preview.duplicate_risk && !riskAccepted)} onClick={() => void confirm()}><Send size={17} />{busy ? "Ожидаем сервер…" : attempted ? "Повторить подтверждение" : "Подтвердить отправку"}</button></div>
    <button className={styles.textButton} onClick={() => void logout()}><LogOut size={16} />Выйти везде</button>
  </dialog>;
}
