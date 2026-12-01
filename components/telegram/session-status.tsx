"use client";
import { LogOut, ShieldCheck } from "lucide-react";
import { finalJobStates, useSession } from "./session-provider";
import { moscowTime } from "./types";
import styles from "@/app/telegram/telegram.module.css";

export function SessionStatus() {
  const { expires, logout } = useSession();
  return <div className={styles.sessionBar}>
    <span><ShieldCheck size={17} aria-hidden="true" /><span>Сессия до {expires ? moscowTime(expires) : "проверки"}</span></span>
    <button className={styles.textButton} onClick={() => void logout()}><LogOut size={17} />Выйти везде</button>
  </div>;
}

export function PendingReplyStatus() {
  const { pending, recoveryBusy, recoveryError, recoverConfirmation, clearConfirmation } = useSession();
  if (!pending) return null;
  const final = pending.job && finalJobStates.has(pending.job.state);
  const state = pending.job?.state;
  return <section className={`${styles.notice} ${styles.recovery}`} aria-label="Восстановление отправки" aria-live="polite"><strong>{!pending.job ? "Подтверждение письма требует проверки" : state === "smtp_confirmed" ? "Письмо принято почтовым сервером" : state === "uncertain" || state === "needs_review" ? "Результат письма требует ручной проверки" : state === "cancelled" ? "Отправка отменена" : state === "failed" ? "Отправка не завершена" : "Задание отправки сохранено"} · заявка № {pending.requestId}</strong><p>{!pending.job ? "Результат мог потеряться при скрытии окна или обрыве связи. Проверка повторит ту же подтверждённую операцию с прежним ключом, сохраняя защиту от повторной отправки." : state === "smtp_confirmed" ? "Принятие сервером не подтверждает доставку или прочтение клиентом." : state === "uncertain" || state === "needs_review" ? "Не повторяйте письмо без проверки истории и отдельного подтверждения риска дубликата." : "Проверка состояния не создаёт новое письмо."}</p>{recoveryError && <p className={styles.error} role="alert">{recoveryError}</p>}<div className={styles.actions}><button className={styles.secondary} disabled={recoveryBusy} onClick={() => void recoverConfirmation()}>{recoveryBusy ? "Проверяем…" : "Восстановить состояние отправки"}</button>{final && <button className={styles.textButton} onClick={() => clearConfirmation(pending.key)}>Скрыть результат</button>}</div></section>;
}
