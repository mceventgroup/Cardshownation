export function directoryInteger(value: string | null | undefined, fallback: number, max: number) {
  if (value == null || value === "") return fallback;
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 ? Math.min(number, max) : null;
}
