import Link from "next/link";
import { Checkbox } from "@/components/ui/checkbox";
import { privacyConsentField, privacyConsentPath } from "@/lib/privacy-policy";

type PersonalDataConsentProps = {
  disabled?: boolean;
  id?: string;
};

export function PersonalDataConsent({ disabled = false, id = "privacy-consent" }: PersonalDataConsentProps) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface/60 p-3 transition-[border-color,background-color,box-shadow] duration-200 ease-premium has-[:checked]:border-primary/50 has-[:checked]:bg-primary/[0.06] has-[:checked]:shadow-[0_0_20px_-12px_rgba(227,6,19,0.45)]"
    >
      <Checkbox
        id={id}
        name={privacyConsentField}
        required
        disabled={disabled}
        className="mt-0.5"
      />
      <span className="text-sm leading-6 text-muted">
        Я даю{" "}
        <Link
          href={privacyConsentPath}
          className="inline-flex min-h-11 items-center align-middle font-medium text-red-400 underline-offset-2 hover:underline"
        >
          согласие на обработку персональных данных для входа администратора
        </Link>
        .
      </span>
    </label>
  );
}
