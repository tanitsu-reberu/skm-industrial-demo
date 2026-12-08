import Link from "next/link";
import { privacyPolicyPath } from "@/lib/privacy-policy";
import { siteConfig } from "@/lib/site-config";
import { CookieSettingsLink } from "@/components/cookie-settings-link";
import { WinterPreferences } from "@/components/winter-preferences";

export function SiteFooter({ winterEnabled = false }: { winterEnabled?: boolean }) {
  return (
    <footer data-no-snow="" className="mt-auto border-t border-border bg-surface/40">
      <div className="section-shell flex flex-col gap-4 py-8 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 text-sm text-muted">
          <p className="font-medium text-white">{siteConfig.companyName}</p>
          <p>ИНН {siteConfig.inn} · ОГРН {siteConfig.ogrn}</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <a href={siteConfig.phoneHref} className="inline-flex min-h-11 items-center hover:text-white">
              {siteConfig.phone}
            </a>
            {" · "}
            <a href={siteConfig.emailHref} className="inline-flex min-h-11 items-center hover:text-white">
              {siteConfig.email}
            </a>
          </p>
        </div>
        <div className="flex flex-col gap-2 text-sm sm:items-end">
          <Link href="/polezno" prefetch={false} className="inline-flex min-h-11 items-center text-muted transition hover:text-white">Полезные материалы</Link>
          <Link href="/contacts" className="inline-flex min-h-11 items-center text-muted transition hover:text-white">
            Контакты и реквизиты
          </Link>
          <Link href={privacyPolicyPath} className="inline-flex min-h-11 items-center text-muted transition hover:text-white">
            Политика обработки персональных данных
          </Link>
          <CookieSettingsLink />
          <WinterPreferences globalEnabled={winterEnabled} />
          <p className="text-muted">© {new Date().getFullYear()} {siteConfig.shortName}</p>
        </div>
      </div>
    </footer>
  );
}
