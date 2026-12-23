"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, KeyRound, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { AdminApi, type AdminAction } from "./admin-api";
import { ApiError } from "./api-client";
import { moscowTime, publicEgressReceiptJson, type AdminStatus, type ProvisionGrant } from "./types";
import { safeBotUrl } from "./ui-state";
import styles from "./admin-setup.module.css";

const lifecycleLabels: Record<AdminStatus["lifecycle"], string> = { unconfigured: "Не настроен", disabled: "Отключён", verified_idle: "Бот проверен", enrollment_only: "Привязка владельца", bound_disabled: "Владелец привязан · доступ выключен", active: "Работает" };
const recoveryCommands = `. .\\scripts\\telegram\\Provision-SkmTelegram.ps1
$publicReceipt = Get-Content -LiteralPath .\\skm-egress-public-registration.json -Raw | ConvertFrom-Json
Register-SkmPublicEgress ([pscustomobject]@{egress=$publicReceipt})`;
function enrollmentLink(raw: string, username: string | undefined) {
  if (!username) return null;
  try { const url = new URL(raw); if (url.protocol !== "https:" || url.hostname !== "t.me" || url.port || url.username || url.password || url.hash || url.pathname !== `/${username}` || [...url.searchParams.keys()].join() !== "start" || !/^[A-Za-z0-9_-]{1,64}$/.test(url.searchParams.get("start") ?? "")) return null; return url.href; } catch { return null; }
}
export function AdminSetup() {
  const [api] = useState(() => new AdminApi()); const [status, setStatus] = useState<AdminStatus | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [grant, setGrant] = useState<ProvisionGrant | null>(null); const [startUrl, setStartUrl] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false); const [offset, setOffset] = useState(0); const [tick, setTick] = useState(Date.now);
  const operation = useRef(0); const inFlight = useRef(false);
  const receiptField = useRef<HTMLTextAreaElement | null>(null);
  const privacyClear = useCallback(() => { operation.current++; api.clear(); setGrant(null); setStartUrl(null); setStatus(null); setConfirmed(false); }, [api]);
  function failure(error: unknown) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    if (error instanceof ApiError && ["AUTH_REQUIRED", "AUTH_EXPIRED", "FORBIDDEN"].includes(error.code)) privacyClear();
    setError(error instanceof ApiError ? error.message : "Состояние сервиса пока недоступно.");
  }
  const refresh = useCallback(async () => {
    if (inFlight.current) return; inFlight.current = true; setBusy(true); setError(""); const generation = operation.current;
    try { const result = await api.status(); if (generation !== operation.current) return; setStatus(result.data); setOffset(Date.parse(result.server_time) - Date.now()); setConfirmed(false); }
    catch (error) { if (generation === operation.current) { if (error instanceof ApiError && ["AUTH_REQUIRED", "AUTH_EXPIRED", "FORBIDDEN"].includes(error.code)) { api.clear(); setStatus(null); } setError(error instanceof ApiError ? error.message : "Не удалось проверить настройки."); } }
    finally { inFlight.current = false; if (generation === operation.current) setBusy(false); }
  }, [api]);
  useEffect(() => {
    void refresh();
    function hidden() { if (document.visibilityState !== "visible") { privacyClear(); setBusy(false); } }
    document.addEventListener("visibilitychange", hidden); window.addEventListener("pagehide", privacyClear);
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => { privacyClear(); clearInterval(timer); document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", privacyClear); };
  }, [api, refresh, privacyClear]);
  useEffect(() => { if (grant && tick + offset >= Date.parse(grant.expires_at)) setGrant(null); if (status?.enrollment && tick + offset >= Date.parse(status.enrollment.expires_at)) setStartUrl(null); }, [tick, offset, grant, status?.enrollment]);
  async function action(name: AdminAction) {
    if (!status || inFlight.current) return;
    if (name === "enrollment/confirm" && (!confirmed || !status.enrollment?.candidate?.bot_confirmed)) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice(""); const generation = operation.current;
    try {
      const enrollment = status.enrollment; const candidate = enrollment?.candidate;
      const result = await api.action(name, status.config_generation, name.startsWith("enrollment/") && enrollment ? { enrollment_id: enrollment.enrollment_id, ...(name === "enrollment/confirm" && candidate ? { candidate_user_id: candidate.user_id, candidate_chat_id: candidate.chat_id } : {}) } : undefined);
      if (generation !== operation.current) return; setStatus(result.data); setOffset(Date.parse(result.server_time) - Date.now()); setConfirmed(false);
      if (name.startsWith("enrollment/")) setStartUrl(null);
      setNotice(name === "disable" ? "Telegram-доступ отключён сервером. Ограничения входа сохранены." : name === "enable" ? "Включение подтверждено сервером." : name === "check" ? "Проверка конфигурации завершена." : "Состояние привязки обновлено.");
    } catch (error) { if (generation === operation.current) failure(error); }
    finally { inFlight.current = false; if (generation === operation.current) setBusy(false); }
  }
  async function provision() {
    if (!status || inFlight.current) return; inFlight.current = true; setBusy(true); setError(""); setGrant(null); const generation = operation.current;
    try { const result = await api.grant(status.config_generation); if (generation === operation.current) { setGrant(result.data); setOffset(Date.parse(result.server_time) - Date.now()); } }
    catch (error) { if (generation === operation.current) failure(error); }
    finally { inFlight.current = false; if (generation === operation.current) setBusy(false); }
  }
  async function start() {
    if (!status || inFlight.current) return; inFlight.current = true; setBusy(true); setError(""); setStartUrl(null); const generation = operation.current;
    try { const result = await api.start(status.config_generation); if (generation !== operation.current) return;
      setStatus(result.data.status); setConfirmed(false); setOffset(Date.parse(result.server_time) - Date.now());
      const safe = enrollmentLink(result.data.start_url, result.data.status.bot?.username); if (!safe) throw new ApiError("UNAVAILABLE"); setStartUrl(safe);
    } catch (error) { if (generation === operation.current) failure(error); }
    finally { inFlight.current = false; if (generation === operation.current) setBusy(false); }
  }
  const candidate = status?.enrollment?.candidate;
  const expiredEnrollment = !!status?.enrollment && tick + offset >= Date.parse(status.enrollment.expires_at);
  const csrfExpired = !!status && tick + offset >= Date.parse(status.csrf_expires_at);
  const disabled = busy || csrfExpired; const botUrl = status?.bot ? safeBotUrl(status.bot.username) : null;
  const publicReceipt = publicEgressReceiptJson(status?.egress);
  function downloadPublicReceipt() {
    if (!publicReceipt) return;
    const url = URL.createObjectURL(new Blob([publicReceipt + "\n"], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "skm-egress-public-registration.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <main className={styles.page}>
    <Link href="/admin" className={styles.back}><ArrowLeft size={17} />В админ-панель</Link>
    <header className={styles.header}><div><p className={styles.eyebrow}>СКМ · интеграции</p><h1>Telegram<span>.</span></h1><p>Подключение бота и личного кабинета заявок.</p></div><button className={styles.secondary} onClick={() => void refresh()} disabled={busy}><RefreshCw size={17} />Обновить состояние</button></header>
    {error && <div className={styles.error} role="alert">{error}</div>}{notice && <p className={styles.notice} role="status">{notice}</p>}
    {!status ? <section className={styles.panel} aria-live="polite"><LockKeyhole size={28} /><h2>{busy ? "Проверяем полный доступ" : "Настройки скрыты"}</h2><p>{busy ? "Запрашиваем защищённое состояние сервиса." : "Для просмотра нужны обе действующие сессии веб-панели. Обновите состояние или повторите вход через /admin."}</p><p>Веб-вход не открывает 24-часовую сессию бота.</p></section> : <>
      <section className={styles.overview}><div><span className={styles.badge}>{lifecycleLabels[status.lifecycle]}</span><h2>{status.bot ? `@${status.bot.username}` : "Бот ещё не подключён"}</h2><p>Поколение конфигурации: {status.config_generation}</p>{botUrl && <a className={styles.back} href={botUrl} target="_blank" rel="noreferrer">Открыть бота<ArrowUpRight size={16} /></a>}</div><div><ShieldCheck size={30} /><p>Вход в мини-приложение выполняется в боте. Срок общей сессии — 24 часа; блокировка после ошибки входа — 72 часа.</p>{status.locked_until && <strong>Блокировка до {moscowTime(status.locked_until)}</strong>}{status.auth_expires_at && <p>Текущая сессия до {moscowTime(status.auth_expires_at)}.</p>}</div></section>
      {csrfExpired && <p className={styles.warning}>Защитный срок формы истёк. Обновите состояние перед действием.</p>}
      <div className={styles.grid}>
        {status.egress && <section className={`${styles.panel} ${styles.wide}`} aria-labelledby="egress-heading"><p className={styles.step}>КАНАЛ СВЯЗИ</p><h2 id="egress-heading">Подключение Telegram</h2><p>{status.egress.mode === "ssh-nl" ? "Защищённый канал через NL-сервер" : "Прямое соединение"}: {status.egress.ready ? "готовность подтверждена сервером" : "готовность ещё не подтверждена"}. Активное поколение: {status.egress.generation}.</p>
          {publicReceipt ? <div className={styles.grant}><strong>Восстановление публичной регистрации</strong><p>Эта квитанция доступна после истечения одноразового допуска. Она содержит только публичный ключ и исходные идентификаторы регистрации. Новый токен или ключ для этого шага не нужен.</p><label htmlFor="egress-public-receipt">Публичная квитанция регистрации</label><textarea ref={receiptField} id="egress-public-receipt" value={publicReceipt} readOnly spellCheck={false} rows={8} /><div className={styles.actions}><button className={styles.secondary} onClick={() => { receiptField.current?.focus(); receiptField.current?.select(); setNotice("Публичная квитанция выделена. Скопируйте её вручную сочетанием Ctrl+C."); }}>Выделить JSON для копирования</button><button className={styles.secondary} onClick={downloadPublicReceipt}>Скачать публичную квитанцию</button></div><details><summary className={styles.secondary}>Как восстановить регистрацию через PowerShell</summary><p>Сохраните скачанный JSON с указанным именем рядом с package.json в проверенной локальной копии проекта. Из её каталога выполните команды ниже. Подключение файла через точку только загружает функции и не запрашивает токен или допуск.</p><label htmlFor="egress-recovery-commands">Команды восстановления публичной регистрации</label><textarea id="egress-recovery-commands" readOnly value={recoveryCommands} spellCheck={false} rows={6} /><p>Функция Register-SkmPublicEgress передаст только публичную квитанцию существующему доверенному помощнику регистрации. После завершения обновите состояние этой страницы и отдельно нажмите «Проверить конфигурацию». Страница не выполняет эти команды автоматически.</p></details></div> : status.egress.pending_generation ? <p className={styles.warning}>Ожидается регистрация поколения {status.egress.pending_generation}. Согласованная публичная квитанция пока недоступна. Обновите состояние; не создавайте новый ключ для повторения этого шага.</p> : <p className={styles.small}>Незавершённой публичной регистрации нет.</p>}
        </section>}
        <section className={styles.panel}><p className={styles.step}>01 / КОНФИГУРАЦИЯ</p><h2><KeyRound size={22} />Безопасное подключение</h2><p>Свежий токен вводится владельцем только в отдельном доверенном PowerShell-скрипте со скрытым вводом. Сначала отзовите ранее раскрытый ключ у BotFather.</p><p>Выделите одноразовый допуск и вставьте его в скрытый запрос скрипта. Не отправляйте его в чат и не добавляйте в текст команды. Затем скрипт отдельно запросит свежий токен скрытым вводом.</p>
          <div className={styles.actions}><button className={styles.primary} onClick={() => void provision()} disabled={disabled || !status.readiness.root_key_qualified}>Создать одноразовый допуск</button><button className={styles.secondary} onClick={() => void action("check")} disabled={disabled || !status.configured || status.verified}>{status.verified ? "Конфигурация проверена" : "Проверить конфигурацию"}</button></div>
          {status.verified && <p className={styles.small}>Первичная проверка токена уже выполнена. Текущую готовность сервисов можно посмотреть, нажав «Обновить состояние». Это не проверка доставки сообщения.</p>}
          {grant && <div className={styles.grant} role="status"><strong>Допуск показан один раз</strong><p>До {moscowTime(grant.expires_at)}. После закрытия или скрытия вкладки он исчезнет.</p><label htmlFor="provision-grant">Допуск для скрытого ввода скрипта</label><textarea id="provision-grant" value={grant.grant} readOnly autoComplete="off" spellCheck={false} rows={3} /><p>Идентификатор операции: <code>{grant.request_id}</code></p><button className={styles.secondary} onClick={() => setGrant(null)}>Скрыть допуск</button></div>}
          <p className={styles.small}>Создание допуска не сохраняет токен и не включает Telegram. Проверка выполняется только по вашей команде.</p>
        </section>
        <section className={styles.panel}><p className={styles.step}>02 / ВЛАДЕЛЕЦ</p><h2>Привязка личного чата</h2>{status.owner ? <p>Привязаны user ID <code>{status.owner.user_id}</code> и chat ID <code>{status.owner.chat_id}</code>.</p> : <p>Короткая одноразовая ссылка связывает личный чат после подтверждения в боте и здесь. Она не предоставляет доступ к заявкам.</p>}
          {!status.enrollment && !status.owner_bound && <button className={styles.primary} disabled={disabled || !status.verified} onClick={() => void start()}>Начать привязку владельца</button>}
          {status.enrollment && <div className={styles.enrollment}><p>{expiredEnrollment ? "Срок привязки истёк." : `Подтвердите до ${moscowTime(status.enrollment.expires_at)}.`}</p>{startUrl && !expiredEnrollment && <a className={styles.primary} href={startUrl} target="_blank" rel="noreferrer">Открыть личный чат бота<ArrowUpRight size={17} /></a>}
            {candidate ? <><h3>Кандидат на привязку</h3><dl className={styles.ids}><div><dt>Имя</dt><dd>{candidate.display_name || "Не указано"}</dd></div><div><dt>Username</dt><dd>{candidate.username || "Не указан"}</dd></div><div><dt>User ID</dt><dd>{candidate.user_id}</dd></div><div><dt>Chat ID</dt><dd>{candidate.chat_id}</dd></div></dl><p>{candidate.bot_confirmed ? "Подтверждение в боте получено." : "Ожидаем подтверждение в боте. Затем обновите состояние."}</p><label className={styles.checkbox}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={disabled || expiredEnrollment || !candidate.bot_confirmed} />Я сверил оба числовых ID с моим личным чатом</label><button className={styles.primary} disabled={disabled || expiredEnrollment || !candidate.bot_confirmed || !confirmed} onClick={() => void action("enrollment/confirm")}><Check size={17} />Подтвердить владельца</button></> : <p>Ожидаем кандидата. После действий в боте нажмите «Обновить состояние».</p>}
            <button className={styles.secondary} disabled={disabled} onClick={() => void action("enrollment/cancel")}>Отменить привязку</button>
          </div>}
          <p className={styles.small}>Если одноразовая ссылка скрыта, отмените незавершённую привязку и создайте новую.</p>
        </section>
        <section className={`${styles.panel} ${styles.wide}`}><p className={styles.step}>03 / ГОТОВНОСТЬ И ДОСТУП</p><h2>Состояние сервисов</h2><ul className={styles.checks}>{([["Корневой ключ подтверждён", status.readiness.root_key_qualified], ["Окружение разрешает работу", status.readiness.environment_enabled], ["Фоновый обработчик доступен", status.readiness.worker_available], ["Почтовый сервис готов", status.readiness.mail_ready], ["Бот проверен", status.verified], ["Владелец привязан", status.owner_bound]] as const).map(([label, ready]) => <li key={label}><span className={ready ? styles.ready : styles.waiting}>{ready ? <Check size={15} /> : "—"}</span>{label}<strong>{ready ? "Готово" : "Ожидается"}</strong></li>)}</ul><p className={styles.small}>Это состояние, наблюдаемое сервером. Оно не означает, что выполнен реальный тест отправки письма или соединения с ботом.</p><div className={styles.actions}><button className={styles.primary} onClick={() => void action("enable")} disabled={disabled || status.enabled || !status.readiness.ready}>Включить Telegram-доступ</button><button className={styles.secondary} onClick={() => void action("disable")} disabled={disabled || (!status.enabled && status.lifecycle === "disabled")}>Отключить Telegram-доступ</button></div><p>Отключение не снимает 72-часовую блокировку и не заменяет выход в боте. Токен, одноразовые коды входа и пароли в этой странице не запрашиваются.</p></section>
        {status.cleanup && <section className={`${styles.panel} ${styles.wide}`} aria-labelledby="cleanup-heading"><p className={styles.step}>ОЧИСТКА СООБЩЕНИЙ</p><h2 id="cleanup-heading">Удаление сообщений из чата</h2><dl className={styles.ids}><div><dt>В очереди или ожидают повтора</dt><dd>{status.cleanup.pending.toLocaleString("ru-RU")}</dd></div><div><dt>Ошибки удаления</dt><dd>{status.cleanup.failed.toLocaleString("ru-RU")}</dd></div></dl>{status.cleanup.failed > 0 && <p className={styles.warning}>Часть сообщений не удалось удалить. Эти случаи требуют проверки; успешное удаление не гарантируется.</p>}<p className={styles.small}>Удаление выполняется по возможности. Уже полученные сообщения и сохранённые копии могут остаться. Отзыв доступа действует независимо от результата удаления. Здесь показаны только счётчики, без идентификаторов чатов и сообщений.</p></section>}
      </div>
    </>}
  </main>;
}
