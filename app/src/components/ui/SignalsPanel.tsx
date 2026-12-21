import { Link } from "react-router-dom";
import type { SignalReport, SignalSource, SignalType } from "../../lib/api";
import type { Website } from "../../lib/types";
import { formatNumber, formatPercent } from "../../lib/format";

const typeLabel: Record<SignalType, string> = {
  call: "Bấm gọi điện",
  zalo: "Bấm Zalo",
  messenger: "Bấm Messenger",
  form: "Gửi form",
};

const sourceLabel: Record<SignalSource, string> = {
  organic: "Tìm kiếm tự nhiên",
  ads: "Quảng cáo",
  social: "Mạng xã hội",
  referral: "Website khác",
  direct: "Trực tiếp / không rõ",
};

function siteUrl(domain: string, path: string) {
  return `${/^https?:\/\//i.test(domain) ? domain.replace(/\/+$/, "") : `https://${domain}`}${path}`;
}

/** Đường dẫn tiếng Việt thường bị mã hoá %E1%BA...; giải mã để đọc được, lỗi thì giữ nguyên. */
function readablePath(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

function Breakdown({ title, rows, total }: { title: string; rows: { label: string; count: number }[]; total: number }) {
  return (
    <div className="flex flex-1 flex-col gap-3">
      <h3 className="text-xs font-medium uppercase tracking-wider text-muted">{title}</h3>
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col gap-1">
          <div className="flex justify-between gap-3 text-sm">
            <span className="text-ink-soft">{r.label}</span>
            <span className="tabular-nums text-ink">
              {formatNumber(r.count)}{" "}
              <span className="text-xs text-muted">({formatPercent((r.count / total) * 100)})</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-alt">
            <div className="h-full rounded-full bg-brand" style={{ width: `${(r.count / total) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** GA4 có những điểm mù mà người xem cần biết để không hiểu nhầm con số. */
function ga4Note(report: SignalReport): string {
  const has = (type: SignalType) => report.byType.some((r) => r.type === type);
  return [
    ` Số từ Google Analytics${report.ga4Sites < report.connectedSites ? ` (${report.ga4Sites} website)` : ""} cập nhật mỗi sáng, đến hết hôm trước`,
    !has("call") && "chưa đếm được lượt bấm gọi",
    has("form") && "form có thể gồm cả form tìm kiếm",
  ]
    .filter(Boolean)
    .join("; ")
    .concat(".");
}

export function SignalsPanel({
  report,
  websites,
  sitesInView,
  isAdmin,
}: {
  report: SignalReport;
  websites: Website[];
  sitesInView: number;
  isAdmin: boolean;
}) {
  if (report.connectedSites === 0) {
    // Chưa đo được thì chỉ admin cần biết; người khác không làm gì được.
    if (!isAdmin) return null;
    return (
      <div className="fade-up rounded-xl border border-dashed border-border bg-surface p-6 text-sm text-muted">
        Chưa có tín hiệu tự động từ {sitesInView === 1 ? "website này" : "website nào"}. Lấy mã đo ở{" "}
        <Link to="/admin/websites" className="font-medium text-ink underline">
          Quản trị → Website
        </Link>{" "}
        để đếm lượt bấm gọi, Zalo, Messenger và gửi form.
      </div>
    );
  }

  const siteById = new Map(websites.map((w) => [w.id, w]));
  return (
    <div className="fade-up rounded-xl border border-border bg-surface p-6">
      <h2 className="mb-2 font-serif text-lg text-ink">Tín hiệu từ website</h2>
      <p className="mb-6 text-xs text-muted">
        Lượt bấm gọi, Zalo, Messenger và gửi form. Đây là ý định liên hệ, chưa phải Lead. Có số liệu từ{" "}
        {new Date(report.since!).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
        {sitesInView > 1 && ` · ${report.connectedSites}/${sitesInView} website đo được`}.
        {report.ga4Sites > 0 && ga4Note(report)}
      </p>

      {report.total === 0 ? (
        <p className="text-sm text-muted">Không có tín hiệu nào trong khoảng thời gian này.</p>
      ) : (
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-8 sm:flex-row">
            <Breakdown
              title="Cách liên hệ"
              total={report.total}
              rows={report.byType.map((r) => ({ label: typeLabel[r.type], count: r.count }))}
            />
            <Breakdown
              title="Khách đến từ"
              total={report.total}
              rows={report.bySource.map((r) => ({ label: sourceLabel[r.source], count: r.count }))}
            />
          </div>

          <div>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted">
              Trang kéo khách liên hệ nhiều nhất
            </h3>
            <p className="mb-3 text-xs text-muted">Tính theo trang đầu tiên khách mở khi vào website.</p>
            <ol className="flex flex-col">
              {report.topPages.map((p) => {
                const site = siteById.get(p.websiteId);
                return (
                  <li
                    key={`${p.websiteId}${p.landingPath}`}
                    className="flex items-center justify-between gap-4 border-b border-border py-2.5 text-sm last:border-0"
                  >
                    <div className="min-w-0">
                      <a
                        href={site ? siteUrl(site.domain, p.landingPath) : undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="break-all text-pale-blue-ink underline-offset-2 hover:underline"
                      >
                        {p.landingPath === "/" ? "Trang chủ" : readablePath(p.landingPath)}
                      </a>
                      {sitesInView > 1 && <p className="text-xs text-muted">{site?.name}</p>}
                    </div>
                    <span className="tabular-nums text-ink">{formatNumber(p.count)}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
