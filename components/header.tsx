import Link from "next/link";
import { ContactDialog } from "@/components/contact-dialog";
import { HeaderNav } from "@/components/header-nav";
import { MobileMenu } from "@/components/mobile-menu";
import { RouteProgress } from "@/components/route-progress";
import { Button } from "@/components/ui/button";
import { getWinterFeatureFlags } from "@/lib/winter-config";
import { WinterHatV1 } from "@/components/winter-details-v1";
import { WinterHat } from "@/components/winter-details";

export function Header({ winterEnabled = false }: { winterEnabled?: boolean }) {
  const Hat = getWinterFeatureFlags().winterHatV2 ? WinterHat : WinterHatV1;
  return (
    <header className={`${winterEnabled ? "winter-header " : ""}tablet-solid-header sticky top-0 z-40 border-b border-border/80 bg-background/[0.82] backdrop-blur-xl has-[#mobile-navigation]:z-50`}>
      <div className="section-shell flex h-16 items-center gap-2 sm:h-[4.5rem] sm:gap-3">
        <Link href="/" className="winter-brand relative flex shrink-0 items-center" aria-label="На главную">
          <picture>
            <source srcSet="/logo.webp" type="image/webp" />
            <img
              src="/logo.png"
              alt="ООО СКМ - сервис вентиляции и холодоснабжения"
              width={56}
              height={56}
              decoding="async"
              fetchPriority="high"
              className="motion-gpu h-11 w-11 object-contain transition-[transform,opacity] duration-200 ease-premium hover:scale-[1.03] hover:opacity-90 active:scale-[0.97] sm:h-14 sm:w-14"
            />
          </picture>
          {winterEnabled ? <Hat /> : null}
        </Link>

        <HeaderNav />

        <div className="header-actions ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
          <ContactDialog>
            <Button className="hidden md:inline-flex">Связаться</Button>
          </ContactDialog>
          <MobileMenu />
        </div>
      </div>
      <RouteProgress />
    </header>
  );
}
