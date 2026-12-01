"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, MiniApi } from "./api-client";
import { clientNonce, getSdk, waitForSdk } from "./sdk";
import type { BotIdentity, ReplyJob } from "./types";
import type { SessionPhase } from "./ui-state";

type State = { phase: SessionPhase; expires: string | null; lockedUntil?: string; message?: string; offset: number };
type PendingConfirmation = { draftId: string; requestId: string; version: string; key: string; job: ReplyJob | null };
export const finalJobStates = new Set(["failed", "smtp_confirmed", "uncertain", "needs_review", "cancelled"]);
type Context = State & { api: MiniApi; bot: BotIdentity | null; retry: () => void; logout: () => Promise<void>; fail: (error: unknown) => void; now: () => number;
  pending: PendingConfirmation | null; recoveryBusy: boolean; recoveryError: string; beginConfirmation: (draftId: string, requestId: string, version: string, key: string) => boolean;
  recordConfirmation: (key: string, job: ReplyJob) => void; clearConfirmation: (key: string) => void; recoverConfirmation: () => Promise<void> };
const SessionContext = createContext<Context | null>(null);
export function useSession() { const value = useContext(SessionContext); if (!value) throw new Error("Session context unavailable"); return value; }
const initial: State = { phase: "booting", expires: null, offset: 0 };

export function SessionProvider({ bot, children }: { bot: BotIdentity | null; children: ReactNode }) {
  const [api] = useState(() => new MiniApi());
  const [state, setState] = useState<State>(initial);
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state); useEffect(() => { stateRef.current = state; }, [state]);
  const launch = useRef<{ initData: string; client_nonce: string; launch_id?: string; launch_nonce?: string; started: number } | null>(null);
  const operation = useRef(0);
  const logoutDeadline = useRef(0);
  const logoutBusy = useRef(false);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const pendingRef = useRef<PendingConfirmation | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false); const [recoveryError, setRecoveryError] = useState("");
  const recoveryRunning = useRef(false); const resume = useRef<() => void>(() => {});
  const clearPrivateOperation = useCallback(() => { pendingRef.current = null; setPending(null); setRecoveryError(""); }, []);
  const fail = useCallback((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") return;
    if (!(error instanceof ApiError)) return;
    if (["AUTH_REQUIRED", "AUTH_EXPIRED", "LOCKED", "FORBIDDEN", "FEATURE_DISABLED"].includes(error.code)) {
      operation.current++; api.invalidate(); launch.current = null;
      clearPrivateOperation();
      setState(s => ({ ...s, expires: null, phase: error.code === "LOCKED" ? "locked" : error.code === "AUTH_EXPIRED" ? "expired" : "anonymous", lockedUntil: error.lockedUntil, message: error.message }));
    }
  }, [api, clearPrivateOperation]);
  useEffect(() => {
    const controller = new AbortController(); const generation = ++operation.current;
    async function connect() {
      setState(s => ({ ...s, phase: "booting", message: undefined }));
      try {
        const sdk = await waitForSdk(controller.signal);
        if (!launch.current) launch.current = { initData: sdk.initData, client_nonce: clientNonce(), started: Date.now() };
        const context = launch.current;
        if (Date.now() - context.started > 90000) throw new ApiError("AUTH_REQUIRED");
        if (!context.launch_id || !context.launch_nonce) {
          const result = await api.launch(context.initData, context.client_nonce);
          context.launch_id = result.data.launch_id; context.launch_nonce = result.data.launch_nonce;
        }
        const exchanged = await api.exchange({ initData: context.initData, client_nonce: context.client_nonce, launch_id: context.launch_id, launch_nonce: context.launch_nonce });
        if (controller.signal.aborted || generation !== operation.current) return;
        api.setBearer(exchanged.data.bearer);
        const session = await api.session();
        if (controller.signal.aborted || generation !== operation.current) return;
        launch.current = null;
        setState({ phase: "active", expires: session.data.auth_expires_at, offset: Date.parse(session.data.server_time) - Date.now() });
      } catch (error) {
        if (controller.signal.aborted || generation !== operation.current) return;
        if (error instanceof Error && error.message === "SDK_UNAVAILABLE") { api.invalidate(); setState({ ...initial, phase: "unsupported" }); return; }
        if (error instanceof ApiError && ["AUTH_REQUIRED", "AUTH_EXPIRED", "LOCKED", "FORBIDDEN", "FEATURE_DISABLED"].includes(error.code)) { fail(error); return; }
        api.invalidate(); clearPrivateOperation(); setState(s => ({ ...s, expires: null, phase: "unavailable", message: "Не удалось проверить доступ. Повторите попытку в этом окне или вернитесь в бота." }));
      }
    }
    void connect();
    return () => { controller.abort(); operation.current = generation + 1; api.invalidate(); };
  }, [api, attempt, fail, clearPrivateOperation]);

  useEffect(() => {
    let checking = false;
    async function check() {
      if (checking || document.visibilityState !== "visible" || !["active", "checking"].includes(stateRef.current.phase)) return;
      checking = true; const generation = operation.current;
      if (stateRef.current.phase === "checking") setState(s => ({ ...s, message: undefined }));
      try {
        const result = await api.session();
        if (generation === operation.current && document.visibilityState === "visible") setState({ phase: "active", expires: result.data.auth_expires_at, offset: Date.parse(result.data.server_time) - Date.now() });
      } catch (error) {
        if (generation !== operation.current) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        fail(error);
        if (error instanceof ApiError && ["AUTH_REQUIRED", "AUTH_EXPIRED", "LOCKED", "FORBIDDEN", "FEATURE_DISABLED"].includes(error.code)) return;
        if (stateRef.current.phase === "active" || stateRef.current.phase === "checking") {
          api.invalidate(false); setState(s => ({ ...s, phase: "checking", message: "Проверка сессии не завершена. Личные данные скрыты. Повторите проверку, чтобы восстановить состояние отправки." }));
        }
      } finally { checking = false; }
    }
    resume.current = () => { void check(); };
    function visibility() {
      if (document.visibilityState !== "visible" && stateRef.current.phase === "active") {
        operation.current++; api.invalidate(false); checking = false;
        setState(s => ({ ...s, phase: "checking" }));
      } else if (document.visibilityState !== "visible" && stateRef.current.phase === "booting") {
        operation.current++; api.invalidate(); setState(s => ({ ...s, phase: "unavailable", expires: null, message: "Открытие было прервано скрытием окна. Повторите проверку доступа." }));
      } else if (document.visibilityState === "visible") void check();
    }
    const interval = setInterval(() => {
      const current = stateRef.current;
      if (current.phase === "active" && current.expires && Date.now() + current.offset >= Date.parse(current.expires)) fail(new ApiError("AUTH_EXPIRED"));
      else void check();
    }, 15000);
    document.addEventListener("visibilitychange", visibility);
    return () => { resume.current = () => {}; clearInterval(interval); document.removeEventListener("visibilitychange", visibility); };
  }, [api, fail]);

  const logout = useCallback(async () => {
    if (logoutBusy.current) return;
    if (!logoutDeadline.current) logoutDeadline.current = Date.now() + 30000;
    operation.current++; api.invalidate(false); launch.current = null;
    clearPrivateOperation();
    setState(s => ({ ...s, phase: "logging_out", expires: null }));
    logoutBusy.current = true;
    try {
      if (Date.now() > logoutDeadline.current) throw new ApiError("AUTH_REQUIRED");
      await api.logout(); api.invalidate();
      setState({ ...initial, phase: "anonymous", message: "Выход подтверждён сервером. Общая Telegram-сессия завершена." });
    } catch {
      if (Date.now() > logoutDeadline.current) api.invalidate();
      setState({ ...initial, phase: "logout_unconfirmed", message: "Данные скрыты. Серверный выход пока не подтверждён. Повторите выход или отправьте /logout в боте." });
    } finally { logoutBusy.current = false; }
  }, [api, clearPrivateOperation]);
  useEffect(() => {
    if (state.phase !== "logout_unconfirmed") return;
    const timer = setTimeout(() => api.invalidate(), Math.max(0, logoutDeadline.current - Date.now()));
    return () => clearTimeout(timer);
  }, [state.phase, api]);
  const now = useCallback(() => Date.now() + stateRef.current.offset, []);
  const beginConfirmation = useCallback((draftId: string, requestId: string, version: string, key: string) => {
    const current = pendingRef.current;
    if (current && current.key !== key && (!current.job || !finalJobStates.has(current.job.state))) return false;
    if (current?.key === key) return true;
    const descriptor = { draftId, requestId, version, key, job: null };
    pendingRef.current = descriptor; setPending(descriptor); setRecoveryError(""); return true;
  }, []);
  const recordConfirmation = useCallback((key: string, job: ReplyJob) => {
    if (pendingRef.current?.key !== key) return;
    const next = { ...pendingRef.current, job }; pendingRef.current = next; setPending(next); setRecoveryError("");
  }, []);
  const clearConfirmation = useCallback((key: string) => { if (pendingRef.current?.key === key) clearPrivateOperation(); }, [clearPrivateOperation]);
  const recoverConfirmation = useCallback(async () => {
    const descriptor = pendingRef.current;
    if (!descriptor || recoveryRunning.current || stateRef.current.phase !== "active") return;
    recoveryRunning.current = true; setRecoveryBusy(true); setRecoveryError("");
    try { const result = descriptor.job ? await api.job(descriptor.job.job_id) : await api.confirm(descriptor.draftId, descriptor.version, descriptor.key); recordConfirmation(descriptor.key, result.data); }
    catch (error) { fail(error); if (!(error instanceof DOMException && error.name === "AbortError")) setRecoveryError(error instanceof ApiError ? error.message : "Состояние отправки не проверено."); }
    finally { recoveryRunning.current = false; setRecoveryBusy(false); }
  }, [api, fail, recordConfirmation]);
  return <SessionContext value={{ ...state, api, bot, fail, now, logout, pending, recoveryBusy, recoveryError, beginConfirmation, recordConfirmation, clearConfirmation, recoverConfirmation,
    retry: () => { if (stateRef.current.phase === "checking") resume.current(); else setAttempt(n => n + 1); } }}>{children}</SessionContext>;
}

export function closeMiniApp() { getSdk()?.close?.(); }
