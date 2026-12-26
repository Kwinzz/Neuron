import type { GroupRestReason } from "@/bindings/GroupRestReason";
import { locale, t } from "@/i18n";

export function restLabel(reason: GroupRestReason): string {
  if (reason === "user") return t("chat.groupResting");
  if (reason === "quota") return t("chat.nonstopRestQuota");
  if (reason === "error") return t("chat.nonstopRestError");
  return t("chat.nonstopRestIdle");
}

export function restTime(until: number, now: number): string {
  const date = new Date(until);
  const options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
  if (date.toDateString() !== new Date(now).toDateString()) {
    options.day = "numeric";
    options.month = "short";
  }
  return date.toLocaleString(locale(), options);
}
