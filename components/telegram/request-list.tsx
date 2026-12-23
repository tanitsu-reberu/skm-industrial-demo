"use client";
import { contactNumber } from "@/lib/contact-number.mjs";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, Mail, RefreshCw } from "lucide-react";
import { useSession } from "./session-provider";
import { ApiError } from "./api-client";
import { moscowTime, viewLabels, type RequestSummary, type RequestView } from "./types";
import styles from "@/app/telegram/telegram.module.css";

export function RequestList({ selected, onSelect, revision }: { selected: string | null; onSelect: (id: string) => void; revision: number }) {
  const { api, fail } = useSession();
  const [view, setView] = useState<RequestView>("new");
  const [items, setItems] = useState<RequestSummary[]>([]);
  const [counts, setCounts] = useState({ new: 0, read: 0, answered: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0); const generation = useRef(0);
  const [updates, setUpdates] = useState(false); const [probeError, setProbeError] = useState(false);
  const firstPage = useRef<string | null>(null);
  const pageAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(); const current = ++generation.current;
    pageAbort.current?.abort(); setBusy(true); setError(""); setItems([]); setCursor(null); setUpdates(false); setProbeError(false); firstPage.current = null;
    void api.list(view, null, controller.signal).then(result => {
      if (current !== generation.current) return;
      setItems(result.data.items); setCounts(result.data.counts); setCursor(result.data.next_cursor);
      firstPage.current = JSON.stringify(result.data.items.map(item => [item.id, item.activity_seq, item.content_version, item.view]));
    }).catch(error => { if (!controller.signal.aborted) { fail(error); setError(error instanceof ApiError ? error.message : "Не удалось загрузить заявки."); } }).finally(() => { if (current === generation.current) setBusy(false); });
    return () => { controller.abort(); pageAbort.current?.abort(); generation.current = current + 1; };
  }, [api, fail, view, refresh]);
  useEffect(() => {
    let active = true; let running = false; let controller: AbortController | null = null;
    async function probe() {
      if (running || document.visibilityState !== "visible" || firstPage.current === null) return;
      running = true; controller = new AbortController();
      try { const result = await api.list(view, null, controller.signal); if (!active) return;
        setCounts(result.data.counts); setProbeError(false);
        const signature = JSON.stringify(result.data.items.map(item => [item.id, item.activity_seq, item.content_version, item.view]));
        if (signature !== firstPage.current) setUpdates(true);
      } catch (error) { if (active && !controller.signal.aborted) { fail(error); setProbeError(true); } }
      finally { running = false; }
    }
    void probe(); const timer = setInterval(() => void probe(), 15000);
    return () => { active = false; controller?.abort(); clearInterval(timer); };
  }, [api, fail, view, revision, refresh]);
  async function more() {
    if (!cursor || busy) return; const current = generation.current;
    const controller = new AbortController(); pageAbort.current = controller; setBusy(true); setError("");
    try { const result = await api.list(view, cursor, controller.signal); if (current !== generation.current) return;
      setItems(old => { const seen = new Set(old.map(i => i.id)); return [...old, ...result.data.items.filter(i => !seen.has(i.id))]; });
      setCounts(result.data.counts); setCursor(result.data.next_cursor);
    } catch (error) { if (!controller.signal.aborted) { fail(error); setError(error instanceof ApiError ? error.message : "Не удалось загрузить страницу."); } }
    finally { if (current === generation.current) setBusy(false); }
  }
  return <section aria-label="Список заявок" className={styles.requestList}>
    <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>Входящие</p><h1>Заявки<span className={styles.redDot} /></h1></div><button className={styles.iconButton} aria-label="Обновить заявки" disabled={busy} onClick={() => setRefresh(n => n + 1)}><RefreshCw size={18} /></button></div>
    <div className={styles.tabs} role="group" aria-label="Категория заявок">{(["new", "read", "answered"] as const).map(tab => <button key={tab} aria-pressed={tab === view} className={tab === view ? styles.tabActive : ""} onClick={() => setView(tab)}>{viewLabels[tab]}<span>{counts[tab]}</span></button>)}</div>
    <div aria-live="polite" aria-busy={busy}>
      {updates && <div className={styles.notice}><strong>Есть изменения в заявках</strong><p>Обновите список, когда будет удобно. Открытая заявка и текст ответа сохранятся.</p><button className={styles.textButton} onClick={() => setRefresh(n => n + 1)}>Обновить список</button></div>}
      {probeError && <p className={styles.hint}>Фоновая проверка временно недоступна. Можно обновить список вручную.</p>}
      {error && <div role="alert" className={styles.error}><p>{error}</p><button className={styles.textButton} onClick={() => setRefresh(n => n + 1)}>Повторить загрузку</button></div>}
      {!items.length && !busy && !error && <div className={styles.empty}><Mail size={28} aria-hidden="true" /><h2>{view === "new" ? "Новых заявок пока нет" : "Здесь пока пусто"}</h2><p>Обновите список позже или выберите другую категорию.</p></div>}
      <ul className={styles.cards}>{items.map(item => <li key={item.id}><button className={`${styles.requestCard} ${selected === item.id ? styles.cardSelected : ""}`} aria-current={selected === item.id ? "true" : undefined} onClick={() => onSelect(item.id)}><span className={styles.cardMeta}><span>{item.public_number ? `№ ${contactNumber(item.public_number, item.is_test)}` : "Заявка"}</span><span>{viewLabels[item.view]}</span></span><strong>{item.name || "Без имени"}</strong><span className={styles.cardBottom}><time dateTime={item.last_activity_at}>{moscowTime(item.last_activity_at)}</time><ArrowUpRight size={18} aria-hidden="true" /></span></button></li>)}</ul>
      {busy && <p className={styles.loading} role="status">Загружаем заявки…</p>}
      {cursor && <button className={styles.loadMore} onClick={() => void more()} disabled={busy}><ArrowDown size={16} />Следующие 25</button>}
    </div>
    <p className={styles.hint}>Категории отражают переписку. Статус обработки на сайте учитывается отдельно.</p>
  </section>;
}
