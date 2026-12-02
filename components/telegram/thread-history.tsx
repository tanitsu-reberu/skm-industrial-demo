"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Check, Mail } from "lucide-react";
import { useSession } from "./session-provider";
import { ApiError } from "./api-client";
import { mergeHistory } from "./ui-state";
import { moscowTime, type HistoryPage } from "./types";
import styles from "@/app/telegram/telegram.module.css";

export function ThreadHistory({ id, initial }: { id: string; initial: HistoryPage }) {
  const { api, fail } = useSession(); const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const box = useRef<HTMLDivElement | null>(null); const anchor = useRef<{ height: number; top: number } | null>(null);
  useLayoutEffect(() => { if (box.current && anchor.current) { box.current.scrollTop = anchor.current.top + box.current.scrollHeight - anchor.current.height; anchor.current = null; } }, [page]);
  useEffect(() => {
    setPage(old => {
      if (initial.items.length && old.items.length && !initial.items.some(item => old.items.some(previous => previous.id === item.id))) return initial;
      const updates = new Map(initial.items.map(item => [item.id, item]));
      const items = old.items.map(item => updates.get(item.id) ?? item);
      const ids = new Set(items.map(item => item.id));
      items.push(...initial.items.filter(item => !ids.has(item.id)));
      items.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
      return { items, next_cursor: old.items.length ? old.next_cursor : initial.next_cursor };
    });
  }, [initial]);
  async function older() {
    if (busy || !page.next_cursor) return; setBusy(true); setError("");
    try { const result = await api.history(id, page.next_cursor); if (box.current) anchor.current = { height: box.current.scrollHeight, top: box.current.scrollTop };
      setPage(old => ({ items: mergeHistory(result.data.items, old.items), next_cursor: result.data.next_cursor }));
    } catch (error) { fail(error); setError(error instanceof ApiError ? error.message : "История временно недоступна."); }
    finally { setBusy(false); }
  }
  return <section className={styles.history}><div className={styles.inlineHeading}><h3>История переписки</h3><span>{page.items.length} сообщений</span></div>
    <div ref={box} className={styles.historyScroll} tabIndex={0} role="region" aria-label="Сообщения по времени">
      {page.next_cursor && <button className={styles.loadMore} disabled={busy} onClick={() => void older()}><ArrowUp size={16} />{busy ? "Загружаем…" : "Ранние сообщения"}</button>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!page.items.length && <p className={styles.hint}>Переписка ещё не началась.</p>}
      <ol className={styles.messages}>{page.items.map(message => <li key={message.id} className={message.direction === "outbound" ? styles.outbound : styles.inbound}><div className={styles.messageMeta}><strong>{message.direction === "outbound" ? "СКМ · ответ" : message.direction === "system" ? "Системное событие" : "Клиент"}</strong><time dateTime={message.created_at}>{moscowTime(message.created_at)}</time></div><p className={styles.plainText}>{message.body}</p><span className={styles.messageState}>{message.state === "smtp_confirmed" ? <><Check size={14} />Принято почтовым сервером</> : message.state === "sent_observed" ? <><Mail size={14} />Найдено в отправленных · доставка не подтверждена</> : message.state === "uncertain" ? "Результат отправки требует проверки" : message.source === "contact_form" ? "Форма на сайте" : message.direction === "inbound" ? "Входящее сообщение" : "Событие истории"}</span></li>)}</ol>
    </div><p className={styles.hint}>Принятие сервером и запись в почте не подтверждают доставку или прочтение клиентом.</p>
  </section>;
}
