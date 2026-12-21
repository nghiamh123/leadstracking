import { cpanelOrigin } from './cpanel-client.js';

/** So sánh với số cũ nhất trong khoảng này để biết hosting đang đầy lên nhanh hay chậm. */
export const STORAGE_WINDOW_DAYS = 30;

export interface StorageDay {
  date: Date;
  usedMb: number | null;
  limitMb: number | null;
  siteMb: number | null;
  inodesUsed: number | null;
  inodesLimit: number | null;
  error: string | null;
  checkedAt: Date;
}

/** `days` xếp từ cũ đến mới. Trả null khi link không phải cPanel (tên miền, WordPress admin...). */
export function summarizeStorage(loginUrl: string, days: StorageDay[]) {
  if (!cpanelOrigin(loginUrl)) return null;
  const measured = days.filter((d) => d.usedMb !== null);
  const first = measured[0];
  const last = measured.at(-1);
  return {
    current: last
      ? {
          usedMb: last.usedMb,
          limitMb: last.limitMb,
          siteMb: last.siteMb,
          inodesUsed: last.inodesUsed,
          inodesLimit: last.inodesLimit,
          measuredAt: last.checkedAt,
        }
      : null,
    change:
      first && last && first !== last
        ? { mb: last.usedMb! - first.usedMb!, since: first.date.toISOString().slice(0, 10) }
        : null,
    error: days.at(-1)?.error ?? null,
  };
}
