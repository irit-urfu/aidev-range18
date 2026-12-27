import { useRef } from "react";

const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const integerFormat = new Intl.NumberFormat("ru-RU");

export function dayLabel(date: string) { return dayFormat.format(new Date(date)); }
export function dateLabel(date: string) { return dateFormat.format(new Date(date)); }

export function money(value: string, signed = false) {
  const amount = BigInt(value);
  const absolute = amount < 0n ? -amount : amount;
  const sign = amount < 0n ? "−" : signed && amount > 0n ? "+" : "";
  return sign + integerFormat.format(absolute / 100n) + "," + String(absolute % 100n).padStart(2, "0") + " ₽";
}

export function amountInput(value: string) {
  const amount = BigInt(value);
  return String(amount / 100n) + "," + String(amount % 100n).padStart(2, "0");
}

export function parseAmount(value: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const kop = BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  return kop > 0n ? kop.toString() : null;
}

export function useAttemptKey() {
  const current = useRef<{ payload: string; key: string } | undefined>(undefined);
  function forPayload(payload: object) {
    const serialized = JSON.stringify(payload);
    if (current.current?.payload !== serialized) {
      current.current = { payload: serialized, key: crypto.randomUUID() };
    }
    return current.current.key;
  }
  function clear() { current.current = undefined; }
  return { forPayload, clear };
}
