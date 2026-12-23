"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { validateContactRequest, type ContactRequestResult } from "@/lib/contact-validation";
import { contactConsentVersion, contactRequestsEnabled, hasPrivacyConsent, privacyConsentMessage, privacyConsentVersion } from "@/lib/privacy-policy";
import {
  createAdminPanelSession,
  createSession,
  destroyAdminPanelSession,
  destroySession,
  getCurrentUser,
  hasAdminPanelAccess,
} from "@/lib/auth";
import { createHash } from "node:crypto";
import { dbGet, dbAll, dbRun, dbTransaction, dbTxGet, getAdminPanelPasswordHash, hasAdminPanelPassword, setAdminPanelPassword, type DbContactRequest, upsertUserByEmail } from "@/lib/db";
import { newContactTestMarker, registerContactTest, removeRegisteredContactTests } from "@/lib/contact-tests";
import { recordSecurityEvent, requestDiagnostics } from "@/lib/security-events";
import { hashPassword, passwordNeedsRehash, verifyPassword } from "@/lib/password";
import { verifyAdminAuthenticator } from "@/lib/totp";
import { configuredAdminEmail } from "@/lib/site-config";
import { getSiteSettings } from "@/lib/site-settings";
import { allowsAdminNetwork } from "@/lib/admin-network";
import { headers } from "next/headers";

export type ActionResult = { ok: boolean; message: string };
export type ContactStatus = DbContactRequest["status"];
export type AdminSnapshot = { contactRequests: DbContactRequest[]; page: number; pageSize: number;
  total: number; counts: Record<ContactStatus, number>; status: ContactStatus; query: string; testCount: number };

const contactRequestStatusSchema = z.enum(["new", "in_progress", "processed"]);

const adminPanelPasswordSchema = z.string().min(8, "Пароль должен быть не короче 8 символов").max(128);

async function reserveAttempt(scope: string, milliseconds: number, limit: number) {
  const window = Math.floor(Date.now() / milliseconds);
  if (scope === "contact:global") {
    await dbRun("DELETE FROM admin_totp_state WHERE email LIKE 'contact:%' AND attempt_window < ?", [window - 2]);
  }
  const result = await dbGet<{ attempts: number }>(
    `INSERT INTO admin_totp_state (email, attempt_window, attempts)
     VALUES (?, ?, 1)
     ON CONFLICT (email) DO UPDATE SET
       attempts = CASE WHEN admin_totp_state.attempt_window = excluded.attempt_window
                       THEN admin_totp_state.attempts + 1 ELSE 1 END,
       attempt_window = excluded.attempt_window
     WHERE admin_totp_state.attempt_window < excluded.attempt_window
        OR (admin_totp_state.attempt_window = excluded.attempt_window AND admin_totp_state.attempts < ?)
     RETURNING attempts`, [scope, window, limit]);
  return Boolean(result);
}

async function requireAdmin() {
  const admin = await getCurrentUser();
  if (admin?.role !== "admin") return null;
  if (!(await hasAdminPanelAccess(admin.id))) return null;
  return admin;
}

export async function getAdminPanelAccessState() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    return { isAdmin: false, hasPassword: false, hasAccess: false };
  }

  const [hasPassword, hasAccess] = await Promise.all([
    hasAdminPanelPassword(user.id),
    hasAdminPanelAccess(user.id),
  ]);

  return { isAdmin: true, hasPassword, hasAccess };
}

export async function setupAdminPanelPasswordAction(formData: FormData): Promise<ActionResult> {
  const admin = await getCurrentUser();
  if (admin?.role !== "admin") return { ok: false, message: "Недостаточно прав" };
  if (await hasAdminPanelPassword(admin.id)) return { ok: false, message: "Пароль админ-панели уже установлен" };

  const password = adminPanelPasswordSchema.safeParse(formData.get("password"));
  const confirm = z.string().safeParse(formData.get("confirm"));
  if (!password.success) return { ok: false, message: password.error.issues[0]?.message ?? "Проверьте пароль" };
  if (!confirm.success || confirm.data !== password.data) {
    return { ok: false, message: "Пароли не совпадают" };
  }

  if (!(await setAdminPanelPassword(admin.id, await hashPassword(password.data)))) {
    return { ok: false, message: "Пароль админ-панели уже установлен" };
  }
  await recordSecurityEvent("password.setup", "success", admin.id);
  await createAdminPanelSession(admin.id);

  revalidatePath("/admin");
  return { ok: true, message: "Пароль установлен. Доступ к админ-панели открыт." };
}

export async function verifyAdminPanelPasswordAction(formData: FormData): Promise<ActionResult> {
  const admin = await getCurrentUser();
  if (admin?.role !== "admin") return { ok: false, message: "Недостаточно прав" };

  const password = z.string().min(1, "Введите пароль").max(128).safeParse(formData.get("password"));
  if (!password.success) {
    await recordSecurityEvent("auth.password", "failure", admin.id);
    return { ok: false, message: password.error.issues[0]?.message ?? "Введите пароль" };
  }

  const storedHash = await getAdminPanelPasswordHash(admin.id);
  if (!storedHash) return { ok: false, message: "Сначала установите пароль админ-панели" };
  if (!(await reserveAttempt("panel:" + admin.id, 300_000, 10))) {
    await recordSecurityEvent("auth.password", "denied", admin.id);
    return { ok: false, message: "Попробуйте позже." };
  }
  if (!(await verifyPassword(password.data, storedHash))) {
    await recordSecurityEvent("auth.password", "failure", admin.id);
    return { ok: false, message: "Неверный пароль админ-панели" };
  }
  if (passwordNeedsRehash(storedHash)) {
    try {
      const upgraded = await hashPassword(password.data);
      await dbRun("UPDATE users SET admin_panel_password = ? WHERE id = ? AND admin_panel_password = ?", [upgraded, admin.id, storedHash]);
      await recordSecurityEvent("password.rehash", "success", admin.id);
    } catch {
      // A busy bounded KDF pool must not invalidate a correctly verified legacy password.
      await recordSecurityEvent("password.rehash", "failure", admin.id);
    }
  }
  await recordSecurityEvent("auth.password", "success", admin.id);

  await createAdminPanelSession(admin.id);

  revalidatePath("/admin");
  return { ok: true, message: "Доступ к админ-панели открыт на 24 часа." };
}

export async function revokeAdminPanelAccessAction() {
  const admin = await getCurrentUser();
  if (admin?.role !== "admin") return { ok: false, message: "Недостаточно прав" } satisfies ActionResult;

  try { await recordSecurityEvent("session.panel_close", "success", admin.id); }
  catch { console.error("[security-audit] panel close log unavailable"); }
  finally { await destroyAdminPanelSession(); }

  revalidatePath("/admin");
  return { ok: true, message: "Доступ к админ-панели закрыт." };
}

export async function createContactRequestAction(formData: FormData): Promise<ContactRequestResult> {
  return submitContactRequest(formData);
}

// Test membership is an internal argument, never a public FormData flag.
async function submitContactRequest(formData: FormData, testMarker?: string): Promise<ContactRequestResult> {
  const siteSettings = await getSiteSettings();
  if (siteSettings.maintenanceEnabled) {
    return { ok: false, kind: "unavailable", message: "Сайт на техническом обслуживании. Позвоните или напишите нам — контакты указаны на странице." };
  }
  if (!contactRequestsEnabled) return { ok: false, kind: "unavailable", message: "Приём заявок через сайт пока закрыт." };
  const input = validateContactRequest(formData, contactConsentVersion);
  if (!input.success) return {
    ok: false, kind: "validation", message: "Проверьте отмеченные поля.",
    fieldErrors: input.fieldErrors, requiresConsentRefresh: input.requiresConsentRefresh,
  };

  const { name, phone, email, comment } = input.data;
  try {
    if (!(await reserveAttempt("contact:global", 60_000, 30))) return { ok: false, kind: "rate_limit", message: "Попробуйте через минуту." };
    const fingerprint = createHash("sha256").update(JSON.stringify([name, phone.replace(/\D/g, ""), email, comment])).digest("hex");
    if (!(await reserveAttempt("contact:" + fingerprint, 60_000, 1))) return { ok: false, kind: "rate_limit", message: "Повторная заявка. Попробуйте через минуту." };
    const diagnostic = await requestDiagnostics();
    const sql = `INSERT INTO contact_requests (name, phone, email, comment, consent_version, consented_at, mail_next_attempt_at,
        diagnostic_ip_hash, diagnostic_agent, diagnostic_at${testMarker ? ", is_test" : ""})
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, ?, CURRENT_TIMESTAMP${testMarker ? ", ?" : ""})`;
    const args = [name || null, phone, email || null, comment, contactConsentVersion, diagnostic.ipHash, diagnostic.agent, ...(testMarker ? [1] : [])];
    if (testMarker) {
      await dbTransaction(async tx => {
        const inserted = await dbTxGet<{ id: number }>(tx, `${sql} RETURNING id`,args);
        if (!inserted) throw new Error("Contact insert returned no id");
        await registerContactTest(tx,inserted.id,testMarker);
      });
    } else await dbRun(sql,args);
  } catch (error) {
    const raw = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    console.error("[contact-request] database write failed", /^[A-Z0-9]{5}$/.test(raw) ? raw : "UNAVAILABLE");
    return { ok: false, kind: "submission", message: "Не удалось отправить заявку. Попробуйте ещё раз или позвоните нам." };
  }

  return { ok: true, message: "Заявка принята. Мы свяжемся с вами." };
}

export async function createTestContactRequestAction(): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Недостаточно прав" };
  const marker = newContactTestMarker();
  const form = new FormData();
  for (const [key,value] of Object.entries({ name: "СКМ — техническая проверка", phone: "+79011860812",
    email: "i@ooo-skmoscow.ru", comment: `${marker}\nТехническая проверка доставки СКМ. Не является обращением клиента.`,
    privacyConsent: "on", consentVersion: contactConsentVersion })) form.set(key,value);
  const result = await submitContactRequest(form,marker);
  if (result.ok) {
    await recordSecurityEvent("contact.test_create", "success", admin.id);
    revalidatePath("/admin");
  }
  return { ok: result.ok, message: result.ok ? `Тестовая заявка отправлена. Метка: ${marker}` : result.message };
}

export async function deleteTestContactRequestsAction(): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Недостаточно прав" };
  const removed = await removeRegisteredContactTests();
  await recordSecurityEvent("contact.test_delete", "success", admin.id, removed);
  revalidatePath("/admin");
  return { ok: true, message: `Удалено тестовых заявок: ${removed}.` };
}

export async function verifyAuthenticatorAction(formData: FormData): Promise<ActionResult> {
  if (!allowsAdminNetwork(await headers())) {
    await recordSecurityEvent("auth.totp", "denied");
    return { ok: false, message: "Вход недоступен с этого подключения." };
  }

  const email = configuredAdminEmail();
  const code = z.string().regex(/^\d{6}$/).safeParse(formData.get("code"));
  if (!email || !code.success) {
    await recordSecurityEvent("auth.totp", "failure");
    return { ok: false, message: "Введите шестизначный код." };
  }
  if (!hasPrivacyConsent(formData)) return { ok: false, message: privacyConsentMessage };

  try {
    if (!(await verifyAdminAuthenticator(email, code.data))) {
      await recordSecurityEvent("auth.totp", "failure");
      return { ok: false, message: "Код не принят. Проверьте время на устройстве и попробуйте с новым кодом позже." };
    }

    await dbRun(
      `INSERT INTO admin_privacy_consents (email, consent_version)
       VALUES (?, ?)
       ON CONFLICT (email, consent_version) DO UPDATE SET received_at = CURRENT_TIMESTAMP`,
      [email, `${privacyConsentVersion}-totp`],
    );
    const admin = await upsertUserByEmail(email);
    await createSession(admin);
    await recordSecurityEvent("auth.totp", "success", admin.id);
    revalidatePath("/admin");
    return { ok: true, message: "Вход выполнен" };
  } catch (error) {
    console.error("[SKM TOTP] verification failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, message: "Не удалось проверить код. Попробуйте позже." };
  }
}

export async function logoutAction() {
  const user = await getCurrentUser();
  try { if (user) await recordSecurityEvent("session.logout", "success", user.id); }
  catch { console.error("[security-audit] logout log unavailable"); }
  finally { await destroySession(); }
  revalidatePath("/");
  revalidatePath("/admin");
}

export async function updateContactRequestStatusAction(formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Недостаточно прав" };

  const requestId = z.coerce.number().int().positive().safeParse(formData.get("requestId"));
  const status = contactRequestStatusSchema.safeParse(formData.get("status"));
  if (!requestId.success || !status.success) return { ok: false, message: "Проверьте заявку и статус" };

  const result = await dbRun("UPDATE contact_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [
    status.data,
    requestId.data,
  ]);

  await recordSecurityEvent("contact.status", result.changes ? "success" : "failure", admin.id, requestId.data);
  revalidatePath("/admin");
  return result.changes ? { ok: true, message: "Статус заявки обновлен" } : { ok: false, message: "Заявка не найдена" };
}

export async function deleteContactRequestAction(formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Недостаточно прав" };

  const requestId = z.coerce.number().int().positive().safeParse(formData.get("requestId"));
  if (!requestId.success) return { ok: false, message: "Проверьте заявку" };

  const result = await dbRun("DELETE FROM contact_requests WHERE id = ?", [requestId.data]);
  await recordSecurityEvent("contact.delete", result.changes ? "success" : "failure", admin.id, requestId.data);
  revalidatePath("/admin");
  return result.changes ? { ok: true, message: "Заявка удалена" } : { ok: false, message: "Заявка не найдена" };
}

export async function getAdminSnapshot(input: { page?: number; query?: string; status?: string } = {}): Promise<AdminSnapshot> {
  const status = contactRequestStatusSchema.safeParse(input.status).data ?? "new";
  const query = String(input.query ?? "").trim().slice(0, 120);
  const pageSize = 25;
  const empty = { contactRequests: [], page: 1, pageSize, total: 0, counts: { new: 0, in_progress: 0, processed: 0 }, status, query, testCount: 0 };
  if (!(await requireAdmin())) return empty;
  const pattern = `%${query.toLowerCase().replace(/[!%_]/g, value => "!" + value)}%`;
  const search = `(LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!' OR LOWER(phone) LIKE ? ESCAPE '!'
    OR LOWER(COALESCE(email, '')) LIKE ? ESCAPE '!' OR LOWER(comment) LIKE ? ESCAPE '!'
    OR CAST(id AS TEXT) LIKE ? ESCAPE '!')`;
  const args = Array(5).fill(pattern);
  const grouped = await dbAll<{ status: ContactStatus; total: number }>(
    `SELECT status, COUNT(*) AS total FROM contact_requests WHERE ${search} GROUP BY status`, args);
  const counts = { new: 0, in_progress: 0, processed: 0 };
  for (const row of grouped) counts[row.status] = Number(row.total);
  const total = counts[status];
  const requested = Number(input.page);
  const page = Math.min(Math.max(1, Number.isSafeInteger(requested) ? requested : 1), Math.max(1, Math.ceil(total / pageSize)));
  const contactRequests = await dbAll<DbContactRequest>(
    `SELECT * FROM contact_requests WHERE status = ? AND ${search} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [status, ...args, pageSize, (page - 1) * pageSize]);
  const testCount = Number((await dbGet<{ total: number }>(`SELECT count(*) AS total FROM contact_request_tests t
    JOIN contact_requests r ON r.id=t.contact_id WHERE r.is_test AND substr(r.comment,1,length(t.marker))=t.marker`))?.total ?? 0);
  return { contactRequests, page, pageSize, total, counts, status, query, testCount };
}
