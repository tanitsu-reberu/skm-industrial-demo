"use client";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, TriangleAlert } from "lucide-react";
import { useSession } from "./session-provider";
import { ApiError } from "./api-client";
import { moscowTime, type ReplyJob } from "./types";
import styles from "@/app/telegram/telegram.module.css";

const labels: Record<ReplyJob["state"], string> = { draft: "Черновик сохранён", queued: "В очереди на отправку", claimed: "Задание принято обработчиком", dispatching: "Идёт отправка", retry_wait: "Ожидается безопасная повторная попытка сервера", failed: "Отправка не завершена", smtp_confirmed: "Письмо принято почтовым сервером", uncertain: "Результат отправки не определён", needs_review: "Требуется ручная проверка", cancelled: "Отправка отменена" };
const terminal = new Set(["failed", "smtp_confirmed", "uncertain", "needs_review", "cancelled"]);
export function ReplyStatus({ initial, onChanged }: { initial: ReplyJob; onChanged: () => void }) {
  const { api, fail, pending, recordConfirmation } = useSession(); const [job, setJob] = useState(initial);
  const pendingKey = pending?.job?.job_id === initial.job_id ? pending.key : undefined;
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0);
  const changed = useRef(onChanged); useEffect(() => { changed.current = onChanged; }, [onChanged]);
  const lastState = useRef(initial.state);
  useEffect(() => {
    let active = true; let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try { const result = await api.job(initial.job_id); if (!active) return;
        if (lastState.current !== result.data.state) changed.current();
        lastState.current = result.data.state; setJob(result.data); setError("");
        if (pendingKey) recordConfirmation(pendingKey, result.data);
        if (!terminal.has(result.data.state)) timer = setTimeout(() => void check(), 3000);
      } catch (error) { if (active) { fail(error); setError(error instanceof ApiError ? error.message : "Состояние пока не проверено."); } }
    }
    if (!terminal.has(initial.state) || revision) void check();
    return () => { active = false; clearTimeout(timer); };
  }, [api, fail, initial.job_id, initial.state, revision, pendingKey, recordConfirmation]);
  async function cancel() {
    if (busy) return; setBusy(true); setError("");
    try { const result = await api.cancel(job.job_id); if (result.data.job) { setJob(result.data.job); if (pendingKey) recordConfirmation(pendingKey, result.data.job); }
      if (result.data.result === "cannot_recall") setError("Отправка уже началась. Отозвать письмо нельзя; проверьте результат."); changed.current();
    } catch (error) { fail(error); setError(error instanceof ApiError ? error.message : "Отмена не подтверждена."); }
    finally { setBusy(false); }
  }
  const uncertain = job.state === "uncertain" || job.state === "needs_review";
  return <section className={uncertain ? styles.warning : styles.notice} aria-live="polite"><div className={styles.inlineHeading}><h3>{job.state === "smtp_confirmed" ? <CheckCircle2 size={20} /> : uncertain || job.state === "failed" ? <TriangleAlert size={20} /> : <Clock3 size={20} />}{labels[job.state]}</h3></div>
    {job.state === "smtp_confirmed" ? <p>SMTP-сервер принял письмо, результат сохранён. Это не подтверждение доставки или прочтения клиентом.</p> : uncertain ? <p>Письмо могло быть принято сервером. Автоматически повторять отправку нельзя. Проверьте историю и почту; новый ответ потребует отдельного подтверждения риска дубликата.</p> : job.state === "cancelled" ? <p>Задание отменено до отправки.</p> : job.state === "failed" ? <p>Проверьте состояние и историю перед новым ответом. Повторная отправка не запускается этой кнопкой проверки.</p> : <p>Обновляем только состояние задания. Проверка не создаёт новое письмо.</p>}
    {!terminal.has(job.state) && job.next_attempt_at && <p>Следующая попытка обработчика: {moscowTime(job.next_attempt_at)}.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.actions}><button className={styles.secondary} onClick={() => setRevision(n => n + 1)}>Проверить состояние</button>{job.cancellable && <button className={styles.secondary} disabled={busy} onClick={() => void cancel()}>{busy ? "Отменяем…" : "Отменить отправку"}</button>}</div>
  </section>;
}
