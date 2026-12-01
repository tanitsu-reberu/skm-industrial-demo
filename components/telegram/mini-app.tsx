"use client";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { SessionProvider, useSession } from "./session-provider";
import { PendingReplyStatus, SessionStatus } from "./session-status";
import { BotFallback } from "./bot-fallback";
import { RequestList } from "./request-list";
import { RequestDetail } from "./request-detail";
import { getSdk } from "./sdk";
import type { BotIdentity } from "./types";
import styles from "@/app/telegram/telegram.module.css";

function Workspace() {
  const { phase } = useSession();
  const [selected, setSelected] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const back = getSdk()?.BackButton; const handler = () => setSelected(null);
    if (!selected || phase !== "active") { back?.hide(); return; }
    back?.show(); back?.onClick(handler);
    return () => { back?.offClick(handler); back?.hide(); };
  }, [selected, phase]);
  if (phase !== "active") return <BotFallback />;
  return <>
    <SessionStatus />
    <PendingReplyStatus />
    <div className={`${styles.workspace} ${selected ? styles.hasSelection : ""}`}>
      <aside className={styles.listPane}><RequestList selected={selected} onSelect={setSelected} revision={revision} /></aside>
      <main className={styles.detailPane}>
        {selected ? <><button className={`${styles.textButton} ${styles.mobileBack}`} onClick={() => setSelected(null)}><ArrowLeft size={18} />К заявкам</button><RequestDetail key={selected} id={selected} onChanged={() => setRevision(n => n + 1)} /></> : <div className={styles.emptySelection}><span className={styles.redRule} /><h2>Каждый запрос —<br />под контролем</h2><p>Выберите заявку, чтобы прочитать историю и подготовить ответ.</p></div>}
      </main>
    </div>
  </>;
}
export function MiniApp({ bot }: { bot: BotIdentity | null }) {
  return <SessionProvider bot={bot}><div className={styles.app}><header className={styles.brandHeader}><span className={styles.wordmark}>СКМ<span>®</span></span><div><strong>Рабочий кабинет</strong><span>Telegram · заявки и ответы</span></div><span className={styles.privatePill}>Личный доступ</span></header><Workspace /><footer className={styles.footer}>СКМ СЕРВИС · МОСКВА<span>Передача данных защищена</span></footer></div></SessionProvider>;
}
