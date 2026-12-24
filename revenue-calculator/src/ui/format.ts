// Display formatting. The engine keeps values unrounded; display rounds to $100.
export function money100(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  let r = Math.round(v / 100) * 100;
  if (Object.is(r, -0)) r = 0;
  const s = Math.abs(r).toLocaleString('en-US');
  return (r < 0 ? '−$' : '$') + s;
}
/** Nearest $10, used only in the PDF calculation appendix. */
export function money10(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  let r = Math.round(v / 10) * 10;
  if (Object.is(r, -0)) r = 0;
  return (r < 0 ? '−$' : '$') + Math.abs(r).toLocaleString('en-US');
}
export function moneyExact(v: number): string {
  return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
export function int(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}
export function units(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v >= 10 ? Math.round(v).toLocaleString('en-US') : (Math.round(v * 10) / 10).toLocaleString('en-US');
}
export function pct(v: number | null | undefined, dp = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return (v * 100).toFixed(dp).replace(/\.0+$/, '') + '%';
}
export function ratio([n, d]: [number, number]): string {
  return d ? `${n} of ${d} (${Math.round((n / d) * 100)}%)` : `${n} of ${d}`;
}
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
export function parseNumber(s: string): number | null {
  const t = s.replace(/[,$%\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
export function withSeparators(n: number | null): string {
  if (n === null) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}
