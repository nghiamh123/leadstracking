import { useState } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { KpiCard } from "../components/ui/KpiCard";
import { FunnelChart } from "../components/ui/FunnelChart";
import { TrendChart } from "../components/ui/TrendChart";
import { WebsiteTrendChart } from "../components/ui/WebsiteTrendChart";
import { Select } from "../components/ui/Select";
import { DateRangePicker } from "../components/ui/DateRangePicker";
import { SignalsPanel } from "../components/ui/SignalsPanel";
import { useWebsites, useUsers } from "../lib/hooks";
import { useSession } from "../lib/session";
import { TodayTasks } from "../components/followups/TodayTasks";
import { dashboardApi, type DashboardSummary, type WebsiteTrendResponse } from "../lib/api";
import { useQuery } from "../lib/queryCache";
import { previousRange, resolveRange, type DateRange, type RangePreset } from "../lib/dateRange";
import { formatDate, formatNumber, formatPercent } from "../lib/format";

function pct(a: number, b: number) {
  return b === 0 ? 0 : (a / b) * 100;
}

/** undefined = kỳ trước bằng 0, không tính được % (chọn khoảng dài thì hay gặp vì chưa có dữ liệu cũ). */
function deltaPct(current: number, prev: number): number | undefined {
  if (prev === 0) return current === 0 ? 0 : undefined;
  return ((current - prev) / prev) * 100;
}

const emptySummary: DashboardSummary = { clicks: 0, leadCount: 0, orderCount: 0 };
const emptyWebsiteTrend: WebsiteTrendResponse = { websites: [], data: [] };

const DEFAULT_WEBSITE_DOMAIN = "quatangsg.vn";

export function Dashboard() {
  const { currentUser } = useSession();
  const { websites, loading: websitesLoading } = useWebsites();
  const { users } = useUsers();
  const salesReps = users.filter((u) => u.role === "sales");

  // null = người dùng chưa tự chọn: dùng website mặc định ngay khi có danh sách website (đã cache
  // thì có ngay lúc mount, không phải chờ thêm một lượt render/effect).
  const [pickedWebsiteId, setWebsiteId] = useState<string | null>(null);
  const websiteId =
    pickedWebsiteId ??
    (websitesLoading
      ? null
      : (websites.find((w) => w.domain === DEFAULT_WEBSITE_DOMAIN)?.id ?? "all"));
  const [repId, setRepId] = useState("all");
  const [{ preset, custom }, setRange] = useState<{ preset: RangePreset; custom: DateRange | null }>({
    preset: "30d",
    custom: null,
  });

  const { start, end, days } = resolveRange(preset, custom);
  const prevRange = previousRange(start, days);
  const filters = {
    start,
    end,
    prevStart: prevRange.start,
    prevEnd: prevRange.end,
    websiteId: !websiteId || websiteId === "all" ? undefined : websiteId,
    salesRepId: repId === "all" ? undefined : repId,
  };
  // Chờ biết website mặc định rồi mới tải, tránh tải 2 lần (tất cả → quatangsg.vn).
  const { data: overview, loading } = useQuery(
    websiteId ? `dashboard:${JSON.stringify(filters)}` : null,
    () => dashboardApi.overview(filters),
  );
  const current = overview?.summary ?? emptySummary;
  const previous = overview?.previous ?? emptySummary;
  const trendData = overview?.trend ?? [];
  const trendByWebsite = overview?.trendByWebsite ?? emptyWebsiteTrend;
  const websiteRows = overview?.byWebsite ?? [];

  // Kỳ trước nằm (một phần) ở trước ngày bắt đầu có traffic thì % tăng giảm là số ảo: không hiện.
  const trafficSince = overview?.trafficSince ?? null;
  const trafficComparable = !!trafficSince && prevRange.start >= trafficSince;

  // Chỉ thêm tầng Tín hiệu khi đã có website đo được; tỷ lệ chỉ đúng khi mọi website đang xem
  // đều đã gắn và đã đo suốt khoảng thời gian chọn.
  const signals = overview?.signals;
  const sitesInView = filters.websiteId ? 1 : websites.length;
  const hasSignals = !!signals && signals.connectedSites > 0;
  const signalsComparable =
    hasSignals &&
    signals.connectedSites >= sitesInView &&
    new Date(signals.since!) < new Date(`${start}T23:59:59+07:00`);

  function exportCsv() {
    const url = dashboardApi.exportUrl({
      start,
      end,
      salesRepId: repId === "all" ? undefined : repId,
    });
    window.open(url, "_blank");
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      {/* Lịch nhắc chăm sóc khách - chỉ các role làm việc với lead. */}
      {currentUser?.role !== "seo" && <TodayTasks />}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4">
        <Select
          label="Website"
          value={websiteId ?? "all"}
          onChange={(e) => setWebsiteId(e.target.value)}
          className="w-full sm:w-48"
        >
          <option value="all">Tất cả website</option>
          {websites.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </Select>
        <Select
          label="Sales phụ trách"
          value={repId}
          onChange={(e) => setRepId(e.target.value)}
          className="w-full sm:w-48"
        >
          <option value="all">Tất cả Sales</option>
          {salesReps.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>

        <button
          onClick={exportCsv}
          className="ml-auto flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-ink-soft transition-colors hover:bg-surface-alt"
        >
          <DownloadSimple size={16} />
          Xuất Excel
        </button>

        <DateRangePicker
          preset={preset}
          range={{ start, end }}
          onChange={(p, c) => setRange({ preset: p, custom: c })}
        />
        {trafficSince && start < trafficSince && (
          <p className="w-full text-xs text-muted">
            Traffic mới có dữ liệu từ {formatDate(trafficSince)}, các ngày trước đó không được tính.
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          index={0}
          label="Tổng Traffic"
          value={formatNumber(current.clicks)}
          delta={trafficComparable ? deltaPct(current.clicks, previous.clicks) : undefined}
        />
        <KpiCard
          index={1}
          label="Tổng Lead"
          value={formatNumber(current.leadCount)}
          delta={deltaPct(current.leadCount, previous.leadCount)}
        />
        <KpiCard
          index={2}
          label="Tổng Đơn hàng"
          value={formatNumber(current.orderCount)}
          delta={deltaPct(current.orderCount, previous.orderCount)}
        />
        <KpiCard
          index={3}
          label="Tỷ lệ chuyển đổi"
          value={formatPercent(pct(current.orderCount, current.clicks), 2)}
          suffix="Traffic → Đơn"
        />
      </div>

      <div className="fade-up rounded-xl border border-border bg-surface p-6">
        <h2 className="mb-6 font-serif text-lg text-ink">Phễu chuyển đổi</h2>
        <FunnelChart
          stages={[
            { label: "Traffic", value: current.clicks, tone: "ink" },
            ...(hasSignals
              ? [
                  {
                    label: "Tín hiệu",
                    value: signals.total,
                    tone: "yellow" as const,
                    hideRate: !signalsComparable,
                  },
                ]
              : []),
            {
              label: hasSignals ? "Lead (sales nhập)" : "Lead",
              value: current.leadCount,
              tone: "blue",
              hideRate: hasSignals && !signalsComparable,
            },
            { label: "Đơn hàng", value: current.orderCount, tone: "green" },
          ]}
        />
        {hasSignals && !signalsComparable && (
          <p className="mt-4 text-xs text-muted">
            Chưa tính tỷ lệ qua tầng Tín hiệu vì còn website chưa đo được, hoặc chưa đủ khoảng thời gian đang xem.
          </p>
        )}
      </div>

      {signals && (
        <SignalsPanel
          report={signals}
          websites={websites}
          sitesInView={sitesInView}
          isAdmin={currentUser?.role === "admin"}
        />
      )}

      <div className="fade-up rounded-xl border border-border bg-surface p-6">
        <h2 className="mb-2 font-serif text-lg text-ink">Xu hướng theo ngày</h2>
        {(websiteId ?? "all") === "all" ? (
          <>
            <p className="mb-4 text-xs text-muted">
              Traffic (click) theo từng website — bấm vào tên để ẩn/hiện đường tương ứng.
            </p>
            <WebsiteTrendChart websites={trendByWebsite.websites} data={trendByWebsite.data} />
          </>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted">
              Đang xem: {websites.find((w) => w.id === websiteId)?.name ?? ""} · Trục trái:
              Traffic (click) · Trục phải: số lượng Lead / Đơn hàng
            </p>
            <TrendChart data={trendData} />
          </>
        )}
      </div>

      <div className="fade-up overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="font-serif text-lg text-ink">So sánh theo website</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted">
                <th className="px-6 py-3 font-medium">Website</th>
                <th className="px-6 py-3 font-medium">Traffic</th>
                <th className="px-6 py-3 font-medium">Tín hiệu</th>
                <th className="px-6 py-3 font-medium">Lead</th>
                <th className="px-6 py-3 font-medium">Đơn hàng</th>
                <th className="px-6 py-3 font-medium">Traffic→Lead</th>
                <th className="px-6 py-3 font-medium">Lead→Đơn</th>
                <th className="px-6 py-3 font-medium">Traffic→Đơn</th>
              </tr>
            </thead>
            <tbody>
              {!loading && websiteRows.map((r) => (
                <tr key={r.websiteId} className="border-b border-border last:border-0">
                  <td className="px-6 py-3 font-medium text-ink-soft">
                    {r.websiteName}
                  </td>
                  <td className="px-6 py-3 tabular-nums">{formatNumber(r.clicks)}</td>
                  <td
                    className="px-6 py-3 tabular-nums"
                    title={r.signalCount === null ? "Website chưa đo được tín hiệu" : undefined}
                  >
                    {r.signalCount === null ? "—" : formatNumber(r.signalCount)}
                  </td>
                  <td className="px-6 py-3 tabular-nums">{formatNumber(r.leadCount)}</td>
                  <td className="px-6 py-3 tabular-nums">{formatNumber(r.orderCount)}</td>
                  <td className="px-6 py-3 tabular-nums">{formatPercent(r.leadRate)}</td>
                  <td className="px-6 py-3 tabular-nums">{formatPercent(r.orderRate)}</td>
                  <td className="px-6 py-3 tabular-nums">{formatPercent(r.totalRate, 2)}</td>
                </tr>
              ))}
              {loading && (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-muted">
                    Đang tải...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
