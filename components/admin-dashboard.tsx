"use client";
import { contactNumber } from "@/lib/contact-number.mjs";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import type { AdminSnapshot } from "@/lib/actions";
import type { DbContactRequest } from "@/lib/db";
import { useRouter } from "next/navigation";
import { FileText, Search, Trash2 } from "lucide-react";
import { createTestContactRequestAction, deleteTestContactRequestsAction, deleteContactRequestAction, updateContactRequestStatusAction } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputWithIcon } from "@/components/ui/input-with-icon";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import { TypewriterText } from "@/components/typewriter-text";

type ContactRequestStatus = "new" | "in_progress" | "processed";

type AdminContactRequest = DbContactRequest;

const contactStatusLabels: Record<ContactRequestStatus, string> = {
  new: "Новая",
  in_progress: "В работе",
  processed: "Обработана",
};

export function AdminDashboard(snapshot: AdminSnapshot) {
  return <ContactRequestsPanel snapshot={snapshot} />;
}

function ContactRequestsPanel({ snapshot }: { snapshot: AdminSnapshot }) {
  const router = useRouter();
  const { contactRequests: requests, counts, status: activeStatus, page, pageSize, total } = snapshot;
  const [selectedRequest, setSelectedRequest] = useState<AdminContactRequest | null>(null);
  const [query, setQuery] = useState(snapshot.query);
  const [message, setMessage] = useState("");
  const [testConfirmation, setTestConfirmation] = useState<boolean | null>(null);
  const [isPending, startTransition] = useTransition();
  const visibleRequests = requests;

  function navigate(status: ContactRequestStatus, nextPage = 1, search = query) {
    const params = new URLSearchParams({ status, page: String(nextPage) });
    if (search.trim()) params.set("q", search.trim());
    router.replace(`/admin?${params}`, { scroll: false });
  }

  useEffect(() => {
    if (query === snapshot.query) return;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ status: activeStatus, page: "1" });
      if (query.trim()) params.set("q", query.trim());
      router.replace(`/admin?${params}`, { scroll: false });
    }, 400);
    return () => clearTimeout(timer);
  }, [query, snapshot.query, activeStatus, router]);

  function updateStatus(request: AdminContactRequest, status: ContactRequestStatus) {
    const formData = new FormData();
    formData.set("requestId", String(request.id));
    formData.set("status", status);

    startTransition(async () => {
      const result = await updateContactRequestStatusAction(formData);
      setMessage(result.message);
      if (result.ok) {
        const updated = { ...request, status, updated_at: new Date().toISOString() };
        setSelectedRequest(updated);
        navigate(status);
        router.refresh();
      }
    });
  }

  function deleteRequest(request: AdminContactRequest) {
    if (!window.confirm(`Удалить заявку №${contactNumber(request.public_number, request.is_test)}?`)) return;

    const formData = new FormData();
    formData.set("requestId", String(request.id));

    startTransition(async () => {
      const result = await deleteContactRequestAction(formData);
      setMessage(result.message);
      if (result.ok) {
        setSelectedRequest(null);
        router.refresh();
      }
    });
  }

  const newCount = counts.new;

  function runTestAction(remove: boolean) {
    setTestConfirmation(null);
    startTransition(async () => {
      const result = await (remove ? deleteTestContactRequestsAction() : createTestContactRequestAction());
      setMessage(result.message);
      if (result.ok) { setSelectedRequest(null); router.refresh(); }
    });
  }

  return (
    <section id="contact-requests" className="rounded-lg border border-border bg-card">
      <div className="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-2xl font-semibold text-white"><TypewriterText text="Заявки" delayMs={80} triggerOnView /></h2>
          <p className="mt-1 text-sm leading-6 text-muted">Обращения из формы на сайте: просмотр, статус и удаление.</p>
          <Link href="/admin/telegram" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-white underline decoration-primary underline-offset-4">Настройка Telegram →</Link>
        </div>
        <span className="shrink-0 rounded-md border border-primary/50 bg-primary/10 px-3 py-2 text-sm font-semibold text-white">
          Новых: {newCount}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        {message ? <p role="status" aria-live="polite" className="w-full rounded-md border border-border bg-surface p-3 text-sm text-white">{message}</p> : null}
        <Button type="button" variant="secondary" disabled={isPending} onClick={() => setTestConfirmation(false)}>Отправить тестовую заявку</Button>
        <Button type="button" variant="secondary" disabled={isPending || !snapshot.testCount} onClick={() => setTestConfirmation(true)}>
          <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />Удалить тестовые ({snapshot.testCount})
        </Button>
        <p className="w-full text-xs leading-5 text-muted">Проверки получают отдельные номера ТЕСТ-1, ТЕСТ-2 и метку SKM-TECH-CHECK. Номера клиентов не расходуются. Массовое удаление сохраняет обычные заявки.</p>
      </div>

      <Dialog open={testConfirmation !== null} onOpenChange={open => { if (!open) setTestConfirmation(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{testConfirmation ? "Удаление тестовых заявок" : "Проверка доставки"}</DialogTitle>
            <DialogDescription>{testConfirmation
              ? `Будут удалены только зарегистрированные проверки: ${snapshot.testCount}. Обычные заявки сохранятся.`
              : "Будет отправлена техническая заявка с публичными контактами СКМ: +79011860812, i@ooo-skmoscow.ru. Согласие на обработку этих данных будет отмечено. Проверка получит отдельный номер ТЕСТ и уникальную метку, не расходуя номера клиентов."}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-3">
            <Button type="button" disabled={isPending} onClick={() => runTestAction(testConfirmation === true)}>
              {testConfirmation ? "Подтвердить удаление тестовых" : "Подтвердить отправку"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setTestConfirmation(null)}>Отмена</Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center xl:justify-between xl:gap-4">
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
          {(["new", "in_progress", "processed"] as ContactRequestStatus[]).map((status) => {
            const active = activeStatus === status;

            return (
              <button
                type="button"
                key={status}
                onClick={() => navigate(status)}
                className={
                  active
                    ? "focus-ring smooth-tab flex min-h-11 shrink-0 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-white shadow-red"
                    : "focus-ring smooth-tab flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-muted hover:border-primary/60 hover:text-white"
                }
              >
                {contactStatusLabels[status]}
                <span className={active ? "rounded bg-black/20 px-2 py-0.5 text-xs text-white" : "rounded bg-card px-2 py-0.5 text-xs text-muted"}>
                  {counts[status]}
                </span>
              </button>
            );
          })}
        </div>
        <InputWithIcon
          icon={Search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Поиск по имени, телефону или комментарию"
          wrapperClassName="w-full min-w-0 shrink-0 sm:w-[22rem] lg:w-[24rem]"
        />
      </div>

      <div className="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Контакт</TableHead>
              <TableHead>Комментарий</TableHead>
              <TableHead>Статус</TableHead>
              <TableHead>Дата</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleRequests.map((request) => (
              <TableRow key={request.id}>
                <TableCell>
                  <p className="font-medium text-white">{request.name || "Без имени"}</p>
                  <p className="text-xs text-muted">Заявка №{contactNumber(request.public_number, request.is_test)}</p>
                  <p className="mt-1 text-sm text-muted">{request.phone}</p>
                  {request.email ? <p className="break-all text-sm text-muted">{request.email}</p> : null}
                  {request.consent_version ? <p className="text-xs text-muted">Согласие от {request.consent_version}</p> : null}
                </TableCell>
                <TableCell>
                  <p className="max-w-xl truncate text-sm text-muted">{request.comment}</p>
                  <p className="text-xs text-muted">Почта: {request.mail_sent_at ? "SMTP принял" : request.mail_status === "retry" ? "Повтор" : "В очереди"} · попыток {request.mail_attempts}</p>
                </TableCell>
                <TableCell>
                  <ContactStatusPill status={request.status} />
                </TableCell>
                <TableCell className="text-muted">{formatDate(request.created_at)}</TableCell>
                <TableCell className="text-right">
                  <Button type="button" variant="secondary" onClick={() => setSelectedRequest(request)}>
                    <FileText className="h-4 w-4" />
                    Открыть
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="grid gap-3 p-4 lg:hidden">
        {visibleRequests.map((request) => (
          <button
            key={request.id}
            type="button"
            onClick={() => setSelectedRequest(request)}
            className="focus-ring rounded-md border border-border bg-surface p-4 text-left"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium text-white">{request.name || "Без имени"}</p>
                  <p className="text-xs text-muted">Заявка №{contactNumber(request.public_number, request.is_test)}</p>
                <p className="mt-1 text-sm text-muted">{request.phone}</p>
                  {request.email ? <p className="break-all text-sm text-muted">{request.email}</p> : null}
                  {request.consent_version ? <p className="text-xs text-muted">Согласие от {request.consent_version}</p> : null}
              </div>
              <ContactStatusPill status={request.status} />
            </div>
            <p className="mt-3 line-clamp-3 text-sm leading-6 text-muted">{request.comment}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm text-muted">
        <p>Найдено: {total}. Страница {page} из {Math.max(1, Math.ceil(total / pageSize))}</p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" disabled={page <= 1 || isPending} onClick={() => navigate(activeStatus, page - 1)}>Назад</Button>
          <Button type="button" variant="secondary" disabled={page * pageSize >= total || isPending} onClick={() => navigate(activeStatus, page + 1)}>Далее</Button>
        </div>
      </div>
      {visibleRequests.length === 0 ? <p className="p-4 text-sm text-muted">В этой вкладке заявок пока нет.</p> : null}

      <Dialog open={!!selectedRequest} onOpenChange={(open) => !open && setSelectedRequest(null)}>
        <DialogContent className="sm:max-w-2xl">
          {selectedRequest ? (
            <>
              <DialogHeader>
                <DialogTitle>Заявка №{contactNumber(selectedRequest.public_number, selectedRequest.is_test)}</DialogTitle>
                <DialogDescription>
                  {selectedRequest.name || "Без имени"} · {selectedRequest.phone} · {formatDate(selectedRequest.created_at)}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="rounded-md border border-border bg-surface p-4">
                  <ContactStatusPill status={selectedRequest.status} />
                  <p className="mt-3 text-sm text-muted">Почта: {selectedRequest.mail_sent_at ? "Принята SMTP-сервером" : selectedRequest.mail_status === "retry" ? "Ожидает повтора" : selectedRequest.mail_status === "sending" ? "Попытка отправки" : "В очереди"}. Попыток: {selectedRequest.mail_attempts}</p>
                  {selectedRequest.mail_last_error ? <p className="text-sm text-muted">Причина: {selectedRequest.mail_last_error}</p> : null}
                  {selectedRequest.mail_next_attempt_at ? <p className="text-sm text-muted">Следующая попытка: {formatDate(selectedRequest.mail_next_attempt_at)}</p> : null}
                  {selectedRequest.mail_sent_at ? <p className="text-sm text-muted">SMTP принял: {formatDate(selectedRequest.mail_sent_at)}</p> : null}
                  {selectedRequest.diagnostic_ip_hash ? <p className="text-sm text-muted">Диагностика: {selectedRequest.diagnostic_ip_hash.slice(0, 12)} · {selectedRequest.diagnostic_agent}</p> : null}
                  <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-muted">{selectedRequest.comment}</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isPending || selectedRequest.status === "new"}
                    onClick={() => updateStatus(selectedRequest, "new")}
                  >
                    Новая
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isPending || selectedRequest.status === "in_progress"}
                    onClick={() => updateStatus(selectedRequest, "in_progress")}
                  >
                    В работе
                  </Button>
                  <Button
                    type="button"
                    disabled={isPending || selectedRequest.status === "processed"}
                    onClick={() => updateStatus(selectedRequest, "processed")}
                  >
                    Обработана
                  </Button>
                </div>
                <Button type="button" variant="outline" disabled={isPending} onClick={() => deleteRequest(selectedRequest)}>
                  <Trash2 className="h-4 w-4" />
                  Удалить заявку
                </Button>
                {message ? <p className="rounded-md border border-border bg-surface p-3 text-sm text-muted">{message}</p> : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ContactStatusPill({ status }: { status: ContactRequestStatus }) {
  const active = status === "new";

  return (
    <span className={active ? "rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-white" : "rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-muted"}>
      {contactStatusLabels[status]}
    </span>
  );
}
