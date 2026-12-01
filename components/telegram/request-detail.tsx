"use client";
import { useEffect, useRef, useState } from "react";
import { Mail, Phone, RefreshCw } from "lucide-react";
import { useSession } from "./session-provider";
import { ApiError } from "./api-client";
import { canAcknowledge } from "./ui-state";
import { moscowTime, viewLabels, type RequestDetail as Detail } from "./types";
import { ThreadHistory } from "./thread-history";
import { ReplyComposer } from "./reply-composer";
import styles from "@/app/telegram/telegram.module.css";

const workflow = { new: "Новая", in_progress: "В работе", processed: "Обработана" };
export function RequestDetail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { api, fail, now } = useSession();
  const [detail, setDetail] = useState<Detail | null>(null); const [error, setError] = useState("");
  const [revision, setRevision] = useState(0); const [readError, setReadError] = useState("");
  const root = useRef<HTMLElement | null>(null); const acknowledged = useRef<string | null>(null);
  const changed = useRef(onChanged); useEffect(() => { changed.current = onChanged; }, [onChanged]);
  useEffect(() => {
    const controller = new AbortController(); setDetail(null); setError(""); setReadError("");
    void api.detail(id, controller.signal).then(result => setDetail(result.data)).catch(error => { if (!controller.signal.aborted) { fail(error); setError(error instanceof ApiError ? error.message : "Не удалось открыть заявку."); } });
    return () => controller.abort();
  }, [id, api, fail, revision]);
  useEffect(() => {
    if (!detail || !root.current || acknowledged.current === detail.view_receipt) return;
    let disposed = false; let running = false;
    const receipt = detail.view_receipt;
    async function acknowledge(visible: boolean) {
      if (running || disposed || !canAcknowledge(visible && document.visibilityState === "visible", true, detail!.view_receipt_expires_at, now())) return;
      running = true;
      try { const result = await api.read(id, receipt); if (!disposed) { acknowledged.current = receipt; setReadError(""); setDetail(current => current?.view_receipt === receipt ? { ...current, request: { ...current.request, view: result.data.view, read_through_seq: result.data.read_through_seq } } : current); changed.current(); } }
      catch (error) { if (!disposed) { fail(error); setReadError("Подтверждение прочтения не получено. Обновите заявку для повторной проверки."); } }
    }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void acknowledge(true); }, { threshold: 0.05 });
    observer.observe(root.current);
    return () => { disposed = true; observer.disconnect(); };
  }, [detail, id, api, fail, now]);
  if (error) return <div className={styles.error} role="alert"><h2>Заявка недоступна</h2><p>{error}</p><button className={styles.secondary} onClick={() => setRevision(n => n + 1)}>Повторить</button></div>;
  if (!detail) return <div className={styles.loading} role="status">Загружаем заявку…</div>;
  const request = detail.request;
  return <article ref={root} className={styles.detail} aria-label={`Заявка ${id}`}>
    <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>Заявка № {id} · {viewLabels[request.view]}</p><h2>{request.name || "Без имени"}</h2></div><button className={styles.iconButton} aria-label="Обновить заявку" onClick={() => setRevision(n => n + 1)}><RefreshCw size={18} /></button></div>
    <div className={styles.detailMeta}><span>Создана {moscowTime(request.created_at)}</span><span className={styles.statusPill}>На сайте: {workflow[request.status]}</span></div>
    <p className={styles.hint}>Новые письма в этой истории появятся после обновления заявки кнопкой ↻. При обновлении несохранённый текст ответа очищается.</p>
    <dl className={styles.contactGrid}><div><dt><Phone size={15} />Телефон</dt><dd>{request.phone || "Не указан"}</dd></div><div><dt><Mail size={15} />Эл. почта</dt><dd>{request.email || "Не указана"}</dd></div></dl>
    <section className={styles.initialMessage}><h3>Сообщение из формы</h3><p className={styles.plainText}>{request.comment || "Без комментария"}</p></section>
    {readError && <p className={styles.error} role="status">{readError}</p>}
    <ThreadHistory key={`history:${id}:${revision}`} id={id} initial={detail.history} />
    {request.reply_available && request.email ? <ReplyComposer key={`reply:${id}:${revision}`} request={request} onChanged={() => changed.current()} /> : <div className={styles.notice}><h3>Ответ по почте недоступен</h3><p>У заявки нет подходящего адреса или отправка пока не готова. Телефон и история остаются доступны.</p></div>}
  </article>;
}
