export function parseDecimal(value: string | number | null | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value == null) return 0;
  let text = String(value).replace(/[\s\u00a0]/g, '').replace(/,/g, '.');
  if (!text) return 0;
  const parts = text.split('.');
  if (parts.length > 2) {
    text = `${parts.slice(0, -1).join('')}.${parts[parts.length - 1]}`;
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isValidDecimalDraft(raw: string): boolean {
  return /^\d*[.,]?\d*$/.test(raw.replace(/[\s\u00a0]/g, ''));
}

export function isValidIntegerDraft(raw: string): boolean {
  return /^\d*$/.test(raw.replace(/[\s\u00a0]/g, ''));
}
