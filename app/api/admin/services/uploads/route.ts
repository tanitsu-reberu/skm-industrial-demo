import { NextResponse } from "next/server";
import { getCurrentUser, hasAdminPanelAccess } from "@/lib/auth";
import { recordSecurityEvent } from "@/lib/security-events";
import { MAX_UPLOAD_BATCH_BYTES, storeServiceImages, UploadError } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES = MAX_UPLOAD_BATCH_BYTES + 2 * 1024 * 1024;
const CANONICAL_ORIGIN = "https://service-skm.ru";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, no-transform" },
  });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  if (origin === CANONICAL_ORIGIN) return true;

  const host = request.headers.get("host");
  if (!host) return false;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.host !== host) return false;
  return parsed.protocol === "https:" || LOCAL_HOSTS.has(parsed.hostname);
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ ok: false, message: "Запрос отклонён." }, 403);

  const admin = await getCurrentUser();
  if (admin?.role !== "admin" || !(await hasAdminPanelAccess(admin.id))) {
    return json({ ok: false, message: "Недостаточно прав." }, 403);
  }

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_REQUEST_BYTES) {
    return json({ ok: false, message: "Слишком большой запрос." }, 413);
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
    return json({ ok: false, message: "Ожидается multipart/form-data." }, 415);
  }

  try {
    const form = await request.formData();
    const urls = await storeServiceImages(form.getAll("files"), admin.id);
    await recordSecurityEvent("service.upload", "success", admin.id, urls.length);
    return json({ ok: true, urls, message: `Загружено файлов: ${urls.length}` });
  } catch (error) {
    if (error instanceof UploadError) return json({ ok: false, message: error.message }, 422);
    return json({ ok: false, message: "Не удалось сохранить изображения." }, 500);
  }
}
