"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Settings2, Snowflake, TriangleAlert } from "lucide-react";
import type { SiteSettings } from "@/lib/site-settings";
import { updateSiteSettingsAction } from "@/lib/site-settings-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TypewriterText } from "@/components/typewriter-text";

const areaClass = "focus-ring min-w-0 w-full resize-y rounded-md border border-border bg-surface px-3 py-3 text-base leading-7 text-white placeholder:text-muted";
const labelClass = "mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted";

function SnowLevel({ value }: { value: number }) {
  if (value < 25) return <>Лёгкий</>;
  if (value < 55) return <>Обычный</>;
  if (value < 80) return <>Заметный</>;
  return <>Интенсивный</>;
}

export function AdminSiteSettings({ settings }: { settings: SiteSettings }) {
  const router = useRouter();
  const [snowEnabled, setSnowEnabled] = useState(settings.snowEnabled);
  const [snowIntensity, setSnowIntensity] = useState(settings.snowIntensity);
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(settings.maintenanceEnabled);
  const [title, setTitle] = useState(settings.maintenanceTitle);
  const [message, setMessage] = useState(settings.maintenanceMessage);
  const [until, setUntil] = useState(settings.maintenanceUntil);
  const [result, setResult] = useState("");
  const [isPending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const response = await updateSiteSettingsAction(formData);
        setResult(response.message);
        if (response.ok) router.refresh();
      } catch {
        setResult("Не удалось подтвердить сохранение. Проверьте соединение и обновите страницу перед повтором.");
      }
    });
  }

  return (
    <section aria-labelledby="admin-site-settings-heading">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="admin-site-settings-heading" className="font-display text-3xl font-semibold text-white">
            <TypewriterText text="Оформление и режим работ" delayMs={80} triggerOnView />
          </h2>
          <p className="mt-2 max-w-3xl text-base leading-7 text-muted">
            Единый сезонный режим «Новый год» для публичного сайта. Режим технических работ независим и закрывает только публичные страницы.
          </p>
        </div>
        {maintenanceEnabled ? (
          <span className="inline-flex shrink-0 items-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-2 text-sm font-semibold text-white">
            <TriangleAlert className="h-4 w-4" aria-hidden="true" />
            Техработы: включено в форме
          </span>
        ) : null}
      </div>

      <form onSubmit={save} className="mt-6 grid gap-6 lg:grid-cols-2">
        <fieldset className="rounded-lg border border-border bg-card p-5 sm:p-6">
          <legend className="flex items-center gap-2 px-1 font-display text-xl font-semibold text-white">
            <Snowflake className="h-5 w-5 text-primary" aria-hidden="true" />
            Режим «Новый год»
          </legend>
          <p className="mt-2 text-sm leading-6 text-muted">
            Управляет всем зимним оформлением целиком: новогодней шапкой на логотипе, снегопадом, сугробами и локальными реакциями. При включённом на устройстве уменьшении движения оформление остаётся спокойным.
          </p>

          <label htmlFor="snowEnabled" className="mt-5 flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-3 text-sm font-medium text-white">
            <Checkbox id="snowEnabled" name="snowEnabled" checked={snowEnabled} onChange={(event) => setSnowEnabled(event.target.checked)} />
            <span>Включить режим «Новый год»</span>
          </label>

          <div className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="snowIntensity" className={labelClass}>Интенсивность</label>
              <output htmlFor="snowIntensity" className="text-sm font-semibold text-white">
                {snowIntensity} · <SnowLevel value={snowIntensity} />
              </output>
            </div>
            <input
              id="snowIntensity"
              name="snowIntensity"
              type="range"
              min={5}
              max={100}
              step={5}
              value={snowIntensity}
              onChange={(event) => setSnowIntensity(Number(event.target.value))}
              className="h-2 w-full cursor-pointer accent-[#ffb020]"
            />
            <div className="mt-2 flex justify-between text-xs text-muted"><span>Тихо</span><span>Заметно</span></div>
            <p className="mt-2 text-xs leading-5 text-muted">После сохранения интенсивность задаёт количество снега и темп накопления сугробов. Скорость падения остаётся одинаковой при любом значении и прокрутке.</p>
          </div>
        </fieldset>

        <fieldset className="rounded-lg border border-border bg-card p-5 sm:p-6">
          <legend className="flex items-center gap-2 px-1 font-display text-xl font-semibold text-white">
            <Settings2 className="h-5 w-5 text-primary" aria-hidden="true" />
            Технические работы
          </legend>
          <p className="mt-2 text-sm leading-6 text-muted">
            После сохранения посетители увидят страницу технических работ. Вход в админку и Telegram останутся доступны.
          </p>

          <label htmlFor="maintenanceEnabled" className="mt-5 flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-3 text-sm font-medium text-white">
            <Checkbox id="maintenanceEnabled" name="maintenanceEnabled" checked={maintenanceEnabled} onChange={(event) => setMaintenanceEnabled(event.target.checked)} />
            <span>Включить режим технических работ</span>
          </label>

          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="maintenanceTitle" className={labelClass}>Заголовок</label>
              <Input id="maintenanceTitle" name="maintenanceTitle" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required />
            </div>
            <div>
              <label htmlFor="maintenanceMessage" className={labelClass}>Текст для посетителей</label>
              <textarea id="maintenanceMessage" name="maintenanceMessage" rows={4} maxLength={1200} required value={message} onChange={(event) => setMessage(event.target.value)} className={areaClass} />
            </div>
            <div>
              <label htmlFor="maintenanceUntil" className={labelClass}>Когда вернёмся <span className="normal-case tracking-normal text-muted">(необязательно)</span></label>
              <Input id="maintenanceUntil" name="maintenanceUntil" value={until} onChange={(event) => setUntil(event.target.value)} maxLength={120} placeholder="например, сегодня до 18:00" />
            </div>
          </div>
        </fieldset>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:col-span-2">
          <Button type="submit" disabled={isPending}>{isPending ? "Сохраняем…" : "Сохранить настройки"}</Button>
          {result ? <p role="status" className="text-sm leading-6 text-muted">{result}</p> : null}
        </div>
      </form>
    </section>
  );
}
