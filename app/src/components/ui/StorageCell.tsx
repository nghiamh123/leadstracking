import { formatDateShort, formatDateTime, formatNumber, formatPercent } from "../../lib/format";
import type { HostingAccount } from "../../lib/types";

const WARN_AT = 0.8;
const DANGER_AT = 0.9;

function formatSize(mb: number): string {
  if (Math.abs(mb) < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} GB`;
}

function levelClass(ratio: number) {
  if (ratio >= DANGER_AT) return { bar: "bg-pale-red-ink", text: "text-pale-red-ink" };
  if (ratio >= WARN_AT) return { bar: "bg-pale-yellow-ink", text: "text-pale-yellow-ink" };
  return { bar: "bg-pale-green-ink", text: "text-ink-soft" };
}

/** Dung lượng hosting của một dòng; `sharedBy` = số website dùng chung tài khoản hosting này. */
export function StorageCell({ hosting, sharedBy }: { hosting: HostingAccount; sharedBy: number }) {
  const { storage } = hosting;
  if (!storage) return <span className="text-muted">—</span>;

  const { current, change, error } = storage;
  if (!current) {
    if (error) return <p className="max-w-[220px] whitespace-normal text-xs text-pale-red-ink">{error}</p>;
    const ready = (hosting.hasPassword || hosting.hasApiToken) && hosting.username;
    return <span className="text-xs text-muted">{ready ? "Chưa đo" : "Cần lưu tài khoản và mật khẩu"}</span>;
  }

  const ratio = current.limitMb ? current.usedMb / current.limitMb : null;
  const level = levelClass(ratio ?? 0);
  const inodeRatio =
    current.inodesLimit && current.inodesUsed !== null ? current.inodesUsed / current.inodesLimit : 0;
  const changeText =
    change && Math.abs(change.mb) >= 1
      ? `${change.mb > 0 ? "+" : "−"}${formatSize(Math.abs(change.mb))} từ ${formatDateShort(change.since)}`
      : null;

  return (
    <div className="w-[220px] whitespace-normal" title={`Đo lúc ${formatDateTime(current.measuredAt)}`}>
      <p className={`text-xs font-medium ${level.text}`}>
        {formatSize(current.usedMb)}
        {current.limitMb ? ` / ${formatSize(current.limitMb)}` : " · không giới hạn"}
        {ratio !== null && ` (${formatPercent(ratio * 100, 0)})`}
      </p>
      {ratio !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-alt">
          <div className={`h-full rounded-full ${level.bar}`} style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
        </div>
      )}
      <div className="mt-1.5 flex flex-col gap-0.5 text-xs text-muted">
        {current.siteMb !== null && <p>Riêng web này: {formatSize(current.siteMb)}</p>}
        {sharedBy > 1 && <p>Tài khoản dùng chung {sharedBy} web</p>}
        {changeText && <p>{changeText}</p>}
        {inodeRatio >= WARN_AT && (
          <p className={levelClass(inodeRatio).text}>
            Số file: {formatNumber(current.inodesUsed!)} / {formatNumber(current.inodesLimit!)}
          </p>
        )}
        {error && (
          <p className="text-pale-red-ink">
            Số đo lúc {formatDateTime(current.measuredAt)}. Lần đo mới nhất lỗi: {error}
          </p>
        )}
      </div>
    </div>
  );
}
