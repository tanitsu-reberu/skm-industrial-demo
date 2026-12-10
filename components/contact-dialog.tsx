"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TypewriterText } from "@/components/typewriter-text";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createContactRequestAction } from "@/lib/actions";
import { contactFieldOrder, validateContactRequest, type ContactField, type ContactFieldErrors, type ContactFieldIssue, type ContactRequestResult } from "@/lib/contact-validation";
import { contactConsentPath, contactConsentVersion, contactRequestsEnabled, privacyConsentField } from "@/lib/privacy-policy";
import { siteConfig } from "@/lib/site-config";
import { announceAnalyticsGoal } from "@/lib/analytics-events";

type ContactDialogProps = {
  children: ReactNode;
  serviceTitle?: string;
};

function ContactRequestForm({ serviceTitle, onSuccess }: Pick<ContactDialogProps, "serviceTitle"> & { onSuccess: () => void }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ContactRequestResult | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const consentId = `${id}-consent`;
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const hasValidated = useRef(false);
  const focusRequested = useRef(false);
  const staleConsent = useRef<ContactFieldIssue[]>([]);
  const [errors, setErrors] = useState<ContactFieldErrors>({});

  useEffect(() => {
    for (const field of contactFieldOrder) {
      formRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${field}"]`)
        ?.setCustomValidity(errors[field]?.[0]?.message ?? "");
    }
    if (!pending && focusRequested.current) {
      focusRequested.current = false;
      const first = contactFieldOrder.find(field => errors[field]?.length);
      if (first) {
        const control = formRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${first}"]`);
        control?.focus();
        control?.reportValidity();
      }
    }
  }, [errors, pending]);

  function check(data: FormData) {
    const validation = validateContactRequest(data, contactConsentVersion);
    const next: ContactFieldErrors = validation.success ? {} : { ...validation.fieldErrors };
    if (staleConsent.current.length) {
      next.privacyConsent = [
        ...(next.privacyConsent ?? []).filter(issue => issue.code !== "consent_version"),
        ...staleConsent.current,
      ];
    }
    return next;
  }

  function refreshErrors(event: FormEvent<HTMLFormElement>) {
    if (inFlight.current) return;
    setResult(null);
    if (hasValidated.current) setErrors(check(new FormData(event.currentTarget)));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || pending || !contactRequestsEnabled) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    hasValidated.current = true;
    const next = check(data);
    setResult(null);
    setErrors(next);
    if (Object.keys(next).length) {
      focusRequested.current = true;
      return;
    }
    inFlight.current = true;
    startTransition(async () => {
      try {
        const response = await createContactRequestAction(data);
        setResult(response);
        if (response.ok) {
          announceAnalyticsGoal("contact_request_success");
          form.reset();
          setConsentChecked(false);
          onSuccess();
        } else if (response.fieldErrors) {
          staleConsent.current = response.requiresConsentRefresh
            ? (response.fieldErrors.privacyConsent ?? []).filter(issue => issue.code === "consent_version") : [];
          focusRequested.current = true;
          setErrors(response.fieldErrors);
        }
      } catch {
        setResult({ ok: false, kind: "network", message: "Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз или позвоните нам. Введённые данные сохранены." });
      } finally {
        inFlight.current = false;
      }
    });
  }

  const describedBy = (field: ContactField) => `${id}-${field}-hint${errors[field]?.length ? ` ${id}-${field}-errors` : ""}`;
  function feedback(field: ContactField, hint: string) {
    return <>
      <span id={`${id}-${field}-hint`} className="text-xs font-normal leading-5 text-muted">{hint}</span>
      {errors[field]?.length ? (
        <span id={`${id}-${field}-errors`} className="sr-only">
          {errors[field]!.map(issue => <span key={issue.code}>{issue.message}</span>)}
        </span>
      ) : null}
    </>;
  }

  return (
    <form ref={formRef} onSubmit={submit} onChange={refreshErrors} noValidate className="grid gap-4">
      <input type="hidden" name="consentVersion" value={contactConsentVersion} />
      <fieldset disabled={pending || !contactRequestsEnabled} className="grid min-w-0 gap-4">
        <label className="skm-stagger-block grid gap-1.5 text-sm font-medium text-white" style={{ animationDelay: "75ms" }}>
          ФИО
          <Input id={`${id}-name`} name="name" autoComplete="name" aria-invalid={Boolean(errors.name?.length)} aria-describedby={describedBy("name")} />
          {feedback("name", "Необязательно · до 120 символов")}
        </label>
        <div className="skm-stagger-block grid min-w-0 items-start gap-4 sm:grid-cols-2" style={{ animationDelay: "140ms" }}>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium leading-5 text-white">
            Телефон
            <Input id={`${id}-phone`} name="phone" type="tel" autoComplete="tel" required aria-invalid={Boolean(errors.phone?.length)} aria-describedby={describedBy("phone")} />
            {feedback("phone", "Обязательно · от 7 цифр · до 32 знаков")}
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium leading-5 text-white">
            Эл. почта
            <Input id={`${id}-email`} name="email" type="email" autoComplete="email" aria-invalid={Boolean(errors.email?.length)} aria-describedby={describedBy("email")} />
            {feedback("email", "Необязательно · до 254 знаков")}
          </label>
        </div>
        <label className="skm-stagger-block grid gap-1.5 text-sm font-medium text-white" style={{ animationDelay: "205ms" }}>
          Сообщение
          <textarea
            name="comment"
            rows={3}
            id={`${id}-comment`}
            aria-invalid={Boolean(errors.comment?.length)}
            aria-describedby={describedBy("comment")}
            defaultValue={serviceTitle ? `Вопрос по услуге «${serviceTitle}»` : undefined}
            className="focus-ring smooth-input w-full rounded-md border border-border bg-surface px-3 py-2.5 text-base text-white hover:border-[#3f3f46]"
          />
          {feedback("comment", "Необязательно · до 1200 символов")}
        </label>
      </fieldset>
      <label
        htmlFor={consentId}
        style={{ animationDelay: "270ms" }}
        className={cn(
          "skm-stagger-block flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface/60 p-3 transition-[border-color,background-color,box-shadow] duration-300 ease-premium",
          consentChecked && "border-primary/70 bg-primary/[0.08] shadow-[0_0_24px_-10px_rgba(227,6,19,0.5)]",
        )}
      >
        <Checkbox
          id={consentId}
          name={privacyConsentField}
          required
          checked={consentChecked}
          disabled={pending}
          onChange={(event) => {
            setConsentChecked(event.currentTarget.checked);
          }}
          aria-labelledby={`${id}-consent-text`}
          aria-invalid={Boolean(errors.privacyConsent?.length)}
          aria-describedby={describedBy("privacyConsent")}
          className="mt-0.5"
        />
        <div id={`${id}-consent-text`} className="min-w-0 flex-1 text-sm leading-6 text-muted">
          <span>
            При передаче своих персональных данных Оператору через данную форму, я даю свое{" "}
          </span>
          <a
            href={contactConsentPath}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => event.stopPropagation()}
            className="focus-ring font-medium text-red-400 underline underline-offset-2"
          >
            согласие
          </a>
          <span>{" "}Оператору на их обработку</span>
          <span
            className={cn(
              "ml-2 inline-flex items-center rounded border border-primary/40 bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-red-200 transition-[opacity,transform] duration-300 ease-premium",
              consentChecked ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0",
            )}
            aria-hidden={!consentChecked}
          >
            Подтверждено
          </span>
        </div>
      </label>
      {feedback("privacyConsent", "Обязательно для отправки.")}
      <div className="skm-stagger-block" style={{ animationDelay: "335ms" }}>
        <Button
          type="submit"
          data-snow-surface="control"
          className={cn(
            "w-full transition-[opacity,transform,background-color] duration-350 ease-premium",
            !consentChecked && contactRequestsEnabled && "bg-primary/80",
          )}
          disabled={pending || !contactRequestsEnabled}
        >
          {pending ? "Отправляем…" : "Отправить заявку"}
        </Button>
      </div>
      {!contactRequestsEnabled ? <p className="skm-stagger-block text-sm text-muted" style={{ animationDelay: "370ms" }}>Приём заявок через сайт пока закрыт.</p> : null}
      {result && !result.ok && result.kind !== "validation" ? (
        <p role="alert" className="text-sm leading-6 text-white">{result.message}</p>
      ) : null}
    </form>
  );
}

function ContactDialogBody({ serviceTitle, onClose }: Pick<ContactDialogProps, "serviceTitle"> & { onClose: () => void }) {
  const [submitted, setSubmitted] = useState(false);
  const successTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (submitted) successTitle.current?.focus();
  }, [submitted]);

  if (submitted) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center py-8 text-center animate-in fade-in-0 zoom-in-95 duration-300 motion-reduce:animate-none">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-primary/30 bg-primary/10" aria-hidden="true">
          <CheckCircle2 className="h-11 w-11 text-primary" strokeWidth={1.75} />
        </div>
        <DialogHeader className="mb-8 max-w-sm space-y-3 pr-0">
          <DialogTitle ref={successTitle} tabIndex={-1} className="text-3xl focus:outline-none">Заявка отправлена</DialogTitle>
          <DialogDescription>Спасибо за обращение. Мы свяжемся с вами по указанным контактам.</DialogDescription>
        </DialogHeader>
        <Button type="button" className="w-full sm:max-w-xs" onClick={onClose}>Закрыть</Button>
      </div>
    );
  }

  return (
    <>
      <DialogHeader className="skm-stagger-block" style={{ animationDelay: "0ms" }}>
        <DialogTitle>
          <TypewriterText text="Связаться с СКМ" delayMs={90} />
        </DialogTitle>
        <DialogDescription>Оставьте заявку или свяжитесь с нами напрямую.</DialogDescription>
      </DialogHeader>
      <ContactRequestForm serviceTitle={serviceTitle} onSuccess={() => setSubmitted(true)} />
      <div className="skm-stagger-block mt-4 flex flex-wrap gap-3 text-sm text-muted" style={{ animationDelay: "390ms" }}>
        <a className="focus-ring min-h-11 content-center underline underline-offset-4" href={siteConfig.phoneHref}>Позвонить</a>
        <a className="focus-ring min-h-11 content-center underline underline-offset-4" href={siteConfig.emailHref}>Написать на почту</a>
      </div>
    </>
  );
}

export function ContactDialog({ children, serviceTitle }: ContactDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent data-winter-dialog="contact">
        <ContactDialogBody serviceTitle={serviceTitle} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
