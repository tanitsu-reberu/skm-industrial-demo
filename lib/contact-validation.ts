import { z } from "zod";

export const contactFieldOrder = ["name", "phone", "email", "comment", "privacyConsent"] as const;
export type ContactField = typeof contactFieldOrder[number];
export type ContactFieldIssue = { code: string; message: string };
export type ContactFieldErrors = Partial<Record<ContactField, ContactFieldIssue[]>>;
export type ContactRequestResult = {
  ok: boolean;
  message: string;
  kind?: "validation" | "unavailable" | "rate_limit" | "submission" | "network";
  fieldErrors?: ContactFieldErrors;
  requiresConsentRefresh?: boolean;
};

export const contactFieldLabels: Record<ContactField, string> = {
  name: "ФИО", phone: "Телефон", email: "Электронная почта", comment: "Сообщение", privacyConsent: "Согласие",
};
const emailSchema = z.string().email();
type ContactData = { name: string; phone: string; email: string; comment: string };
type ValidationResult = { success: true; data: ContactData } | {
  success: false; fieldErrors: ContactFieldErrors; requiresConsentRefresh: boolean;
};

/** Shared browser/server policy. FormData values stay unknown until checked; Files are not coerced. */
export function validateContactRequest(form: Pick<FormData, "get">, consentVersion: string): ValidationResult {
  const fieldErrors: ContactFieldErrors = {};
  const add = (field: ContactField, code: string, message: string) => {
    (fieldErrors[field] ??= []).push({ code, message });
  };
  const read = (field: keyof ContactData) => {
    const raw = form.get(field);
    if (raw === null || raw === undefined) return "";
    if (typeof raw !== "string") {
      add(field, "type", "Введите текст, а не файл.");
      return "";
    }
    return raw.trim();
  };
  const name = read("name"), phone = read("phone"), email = read("email"), comment = read("comment");
  if (name.length > 120) add("name", "length", "ФИО — не более 120 символов.");
  if (name && !/\p{L}/u.test(name)) add("name", "name", "Укажите имя буквами; поле можно оставить пустым. Имя не может состоять только из цифр или символов.");
  if (!phone && !fieldErrors.phone) add("phone", "required", "Укажите телефон для связи.");
  if (phone) {
    if (phone.length > 32) add("phone", "length", "Телефон — не более 32 символов с учётом пробелов и скобок.");
    if (/\p{L}/u.test(phone)) add("phone", "letters", "В телефоне не должно быть букв.");
    else if (!/^\+?[0-9 ()-]+$/.test(phone)) add("phone", "syntax", "Используйте цифры 0–9, пробелы, скобки и дефис; знак + допустим только в начале.");
    if (phone.replace(/\D/g, "").length < 7) add("phone", "short", "В телефоне должно быть не менее 7 цифр.");
  }
  if (email.length > 254) add("email", "length", "Электронная почта — не более 254 символов.");
  if (email && !emailSchema.safeParse(email).success) add("email", "email", "Укажите корректный адрес электронной почты, например name@example.ru, или оставьте поле пустым.");
  if (comment.length > 1200) add("comment", "length", "Сообщение — не более 1200 символов.");
  if (form.get("privacyConsent") !== "on") add("privacyConsent", "required", "Для отправки заявки подтвердите согласие на обработку персональных данных.");
  const requiresConsentRefresh = form.get("consentVersion") !== consentVersion;
  if (requiresConsentRefresh) add("privacyConsent", "consent_version", "Обновите страницу и ознакомьтесь с актуальным согласием.");
  return Object.keys(fieldErrors).length
    ? { success: false, fieldErrors, requiresConsentRefresh }
    : { success: true, data: { name, phone, email, comment } };
}
