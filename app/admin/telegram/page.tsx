import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getAdminPanelAccessState } from "@/lib/actions";
import { AdminPanelGate } from "@/components/admin-panel-gate";
import { AdminSetup } from "@/components/telegram/admin-setup";

export const dynamic = "force-dynamic";
export const metadata = { title: "Telegram | Админ СКМ", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function TelegramAdminPage() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return <main className="section-shell grid min-h-[65vh] place-items-center py-16"><div className="max-w-lg text-center"><h1 className="font-display text-3xl font-semibold text-white">Доступ запрещён</h1><p className="mt-4 text-muted">Настройка Telegram доступна только администратору после полного входа в веб-панель.</p><Link className="mt-6 inline-flex min-h-11 items-center rounded-md border border-border px-5 text-white" href="/login?next=/admin">Войти в админ-панель</Link></div></main>;
  const access = await getAdminPanelAccessState();
  if (!access.hasAccess) return <AdminPanelGate hasPassword={access.hasPassword} />;
  return <AdminSetup />;
}
