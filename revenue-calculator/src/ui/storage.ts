// localStorage access, every call wrapped in try/catch (private mode, blocked storage, quota).
export function load<T>(key: string): T | null {
  try { const s = window.localStorage.getItem(key); return s ? (JSON.parse(s) as T) : null; } catch { return null; }
}
export function save(key: string, value: unknown): boolean {
  try { window.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
export function remove(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}
