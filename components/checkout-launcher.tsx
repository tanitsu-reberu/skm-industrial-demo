"use client";

import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContactDialog } from "@/components/contact-dialog";
import type { Service } from "@/lib/services";

export function CheckoutLauncher({ service, action = "Связаться по услуге" }: { service: Pick<Service, "title">; action?: string }) {
  return (
    <ContactDialog serviceTitle={service.title}>
      <Button size="xl" className="h-auto min-h-14 w-full max-w-full px-4 py-3 leading-snug sm:w-auto sm:px-7">
        <MessageCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span className="min-w-0 text-balance">{action}</span>
      </Button>
    </ContactDialog>
  );
}
