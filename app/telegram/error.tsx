"use client";
import styles from "./telegram.module.css";

export default function TelegramError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className={styles.app}><section className={styles.fallback}><p className={styles.eyebrow}>СКМ · Telegram</p><h1>Не удалось открыть кабинет</h1><p>Личные данные скрыты. Повторите открытие или вернитесь к командам бота.</p><button className={styles.primary} onClick={reset}>Повторить</button></section></main>;
}
