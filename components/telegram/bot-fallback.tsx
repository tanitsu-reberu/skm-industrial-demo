"use client";
import { ArrowUpRight, LockKeyhole, RefreshCw } from "lucide-react";
import { closeMiniApp, useSession } from "./session-provider";
import { moscowTime } from "./types";
import { safeBotUrl } from "./ui-state";
import styles from "@/app/telegram/telegram.module.css";

export function BotFallback() {
  const session = useSession(); const url = session.bot ? safeBotUrl(session.bot.username) : null;
  const busy = session.phase === "booting" || (session.phase === "checking" && !session.message) || session.phase === "logging_out";
  return <section className={styles.fallback} aria-live="polite" aria-busy={busy}>
    <div className={styles.iconTile}><LockKeyhole size={28} aria-hidden="true" /></div>
    <p className={styles.eyebrow}>Защищённое рабочее пространство</p>
    <h1>{busy ? session.phase === "logging_out" ? "Завершаем сессию" : "Проверяем доступ" : session.phase === "locked" ? "Доступ временно закрыт" : session.phase === "unsupported" ? "Продолжите в Telegram" : "Вход через бота"}</h1>
    <p>{session.message ?? (busy ? "Подтверждаем действующую сессию на сервере." : "Авторизация выполняется только в личном чате с ботом. Откройте мини-приложение его кнопкой после входа.")}</p>
    {session.lockedUntil && <p>Блокировка до <strong>{moscowTime(session.lockedUntil)}</strong>. Веб-панель не снимает её.</p>}
    {!busy && <div className={styles.actions}>
      {(session.phase === "unavailable" || session.phase === "checking") && <button className={styles.primary} onClick={session.retry}><RefreshCw size={17} />Повторить проверку</button>}
      {session.phase === "logout_unconfirmed" && <button className={styles.primary} onClick={() => void session.logout()}>Повторить выход</button>}
      {url && <a className={styles.secondary} href={url} rel="noreferrer" target="_blank">Открыть бота<ArrowUpRight size={17} /></a>}
      <button className={styles.secondary} onClick={closeMiniApp}>Закрыть окно</button>
    </div>}
    {!busy && <small>Единая сессия действует до 24 часов с момента входа в боте. После ошибки входа доступ блокируется на 72 часа. Здесь код входа не запрашивается.</small>}
  </section>;
}
