import Link from "next/link";
import { AdminSecurity } from "@/components/admin-security";
import { LockKeyhole, LogOut } from "lucide-react";
import { AdminDashboard } from "@/components/admin-dashboard";
import { AdminPanelGate } from "@/components/admin-panel-gate";
import { AdminServicesManager } from "@/components/admin-services-manager";
import { AdminSiteSettings } from "@/components/admin-site-settings";
import { AdminTabs } from "@/components/admin-tabs";
import { getAllServicesForAdmin } from "@/lib/services-db";
import { getSiteSettings } from "@/lib/site-settings";
import { PageTransition } from "@/components/page-transition";
import { TypewriterText } from "@/components/typewriter-text";
import { Button } from "@/components/ui/button";
import { getAdminSnapshot, getAdminPanelAccessState, logoutAction } from "@/lib/actions";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Админ | СКМ",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const param = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : undefined;
  };
  const user = await getCurrentUser();

  if (!user || user.role !== "admin") {
    return (
      <PageTransition>
        <main className="section-shell grid min-h-[calc(100vh-5rem)] place-items-center py-12">
          <div className="max-w-xl rounded-lg border border-border bg-card p-6 text-center sm:p-8">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-md border border-primary/40 bg-primary/10 text-primary">
              <LockKeyhole className="h-6 w-6" />
            </div>
            <h1 className="mt-5 font-display text-3xl font-semibold text-white">Доступ запрещён</h1>
            <p className="mt-3 text-base leading-7 text-muted">
              Админ-панель доступна только администраторам. Войдите с разрешённым email.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Button asChild>
                <Link href="/login?next=/admin">Войти</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href="/">На главную</Link>
              </Button>
            </div>
          </div>
        </main>
      </PageTransition>
    );
  }

  const adminAccess = await getAdminPanelAccessState();
  if (!adminAccess.hasAccess) {
    return (
      <PageTransition>
        <AdminPanelGate hasPassword={adminAccess.hasPassword} />
      </PageTransition>
    );
  }

  const [snapshot, adminServices, siteSettings] = await Promise.all([
    getAdminSnapshot({ page: Number(param("page")), query: param("q"), status: param("status") }),
    getAllServicesForAdmin(),
    getSiteSettings(),
  ]);

  return (
    <PageTransition>
      <main className="section-shell py-10 sm:py-14">
        <div className="mb-8 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-sm text-muted">Администратор: {user.email}</p>
            <h1 className="mt-2 font-display text-4xl font-semibold text-white sm:text-5xl"><TypewriterText text="Админ-панель" delayMs={80} /></h1>
            <p className="mt-3 max-w-3xl text-base leading-7 text-muted">
              Управление каталогом услуг и заявками с сайта.
            </p>
          </div>
          <form action={logoutAction} className="shrink-0">
            <Button type="submit" variant="secondary">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Выйти
            </Button>
          </form>
        </div>

        <AdminTabs
          newCount={snapshot.counts.new}
          serviceCount={adminServices.length}
          requests={<AdminDashboard {...snapshot} />}
          services={
            <div>
              <div className="mb-6">
                <h2 id="admin-services-heading" className="font-display text-3xl font-semibold text-white">
                  <TypewriterText text="Каталог услуг" delayMs={80} triggerOnView />
                </h2>
                <p className="mt-2 max-w-3xl text-base leading-7 text-muted">
                  Создание и редактирование услуг: описание, цены, фотографии и SEO. Изменения сразу попадают на сайт.
                </p>
              </div>
              <AdminServicesManager services={adminServices} />
            </div>
          }
          appearance={<AdminSiteSettings settings={siteSettings} />}
          security={<AdminSecurity before={param("auditBefore")} sessionBefore={param("sessionBefore")} />}
        />
      </main>
    </PageTransition>
  );
}
