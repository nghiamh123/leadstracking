import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SignalsService } from '../signals/signals.service.js';
import { leadOrderScope } from '../common/scope.js';
import type { JwtPayload } from '../common/types/jwt-payload.js';

export interface DashboardQuery {
  websiteId?: string;
  start: string;
  end: string;
  salesRepId?: string;
}

function listDates(start: string, end: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(start);
  const endDate = new Date(end);
  while (cursor <= endDate) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

/**
 * Chỉ giữ các ngày nằm trong khoảng có dữ liệu, không thì những ngày chưa có số bị vẽ thành 0:
 * cuối khoảng vì Search Console trả trễ vài ngày, đầu khoảng vì chọn dài hơn (vd 16 tháng) số
 * liệu đang lưu. Khoảng chọn không có dữ liệu nào thì giữ nguyên.
 */
function trimToData(dates: string[], first: string | undefined, last: string | undefined): string[] {
  if (!last) return dates;
  return dates.filter((date) => date <= last && (!first || date >= first));
}

/** Ngày (YYYY-MM-DD) sớm nhất trong các danh sách. */
function earliestDate(...lists: Iterable<string>[]): string | undefined {
  let min: string | undefined;
  for (const list of lists) for (const date of list) if (!min || date < min) min = date;
  return min;
}

/** Ngày (YYYY-MM-DD) muộn nhất trong các danh sách; so sánh chuỗi ISO là đủ. */
function latestDate(...lists: Iterable<string>[]): string | undefined {
  let max: string | undefined;
  for (const list of lists) for (const date of list) if (!max || date > max) max = date;
  return max;
}

@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    private signals: SignalsService,
  ) {}

  async summary(user: JwtPayload, query: DashboardQuery) {
    const [clicks, leadCount, orderCount] = await Promise.all([
      this.sumClicks(query),
      this.countLeads(user, query),
      this.countOrders(user, query),
    ]);
    return { clicks, leadCount, orderCount };
  }

  async trend(user: JwtPayload, query: DashboardQuery) {

    const [sinceBySite, traffic, leads, orders] = await Promise.all([
      this.trafficSinceBySite(query.websiteId),
      this.prisma.gscDailyTraffic.findMany({
        where: {
          websiteId: query.websiteId,
          date: { gte: new Date(query.start), lte: new Date(query.end) },
        },
        select: { date: true, clicks: true },
      }),
      this.prisma.lead.findMany({
        where: { AND: this.leadOrderConditions(user, query) },
        select: { date: true },
      }),
      this.prisma.order.findMany({
        where: { AND: this.leadOrderConditions(user, query) },
        select: { date: true },
      }),
    ]);

    // Gom theo ngày một lượt (Map) thay vì lọc lại toàn bộ mảng cho từng ngày.
    const clicksByDate = sumByDate(traffic, (t) => t.clicks);
    const leadsByDate = sumByDate(leads, () => 1);
    const ordersByDate = sumByDate(orders, () => 1);
    const lastTrafficDate = latestDate(clicksByDate.keys());
    const trafficSince = earliestDate(sinceBySite.values());
    const dates = trimToData(
      listDates(query.start, query.end),
      // Chưa có GSC thì không cắt đầu: ngày không có Lead/Đơn là số 0 thật.
      trafficSince && earliestDate([trafficSince], leadsByDate.keys(), ordersByDate.keys()),
      latestDate(clicksByDate.keys(), leadsByDate.keys(), ordersByDate.keys()),
    );
    return dates.map((date) => ({
      date,
      // Ngoài khoảng có số liệu GSC (Lead/Đơn cũ hoặc mới hơn) thì để null: đường traffic ngắt thay vì rơi về 0.
      clicks:
        (lastTrafficDate && date > lastTrafficDate) || (trafficSince && date < trafficSince)
          ? null
          : (clicksByDate.get(date) ?? 0),
      leads: leadsByDate.get(date) ?? 0,
      orders: ordersByDate.get(date) ?? 0,
    }));
  }

  /** Traffic theo ngày, tách riêng từng website (dùng cho chart nhiều đường khi xem "Tất cả website"). */
  async trendByWebsite(query: { start: string; end: string }) {
    const [sinceBySite, websites, traffic] = await Promise.all([
      this.trafficSinceBySite(),
      this.prisma.website.findMany({
        orderBy: { name: 'asc' },
        select: { id: true, name: true, domain: true },
      }),
      this.prisma.gscDailyTraffic.findMany({
        where: { date: { gte: new Date(query.start), lte: new Date(query.end) } },
        select: { websiteId: true, date: true, clicks: true },
      }),
    ]);

    const clicks = new Map<string, number>();
    const lastDateBySite = new Map<string, string>();
    for (const t of traffic) {
      const date = t.date.toISOString().slice(0, 10);
      const key = `${t.websiteId}|${date}`;
      clicks.set(key, (clicks.get(key) ?? 0) + t.clicks);
      if (date > (lastDateBySite.get(t.websiteId) ?? '')) lastDateBySite.set(t.websiteId, date);
    }
    const dates = trimToData(
      listDates(query.start, query.end),
      earliestDate(sinceBySite.values()),
      latestDate(lastDateBySite.values()),
    );
    const data = dates.map((date) => {
      const row: Record<string, string | number | null> = { date };
      for (const site of websites) {
        const since = sinceBySite.get(site.id);
        const last = lastDateBySite.get(site.id);
        // Mỗi website chỉ vẽ trong khoảng có dữ liệu của chính nó (bắt đầu trễ hoặc dừng sớm hơn site khác).
        const outside = (last && date > last) || (since && date < since);
        row[site.id] = outside ? null : (clicks.get(`${site.id}|${date}`) ?? 0);
      }
      return row;
    });

    return { websites, data };
  }

  async byWebsite(user: JwtPayload, query: Omit<DashboardQuery, 'websiteId'>) {
    // Query gom nhóm theo website thay vì vài query cho mỗi website (N+1).
    const range = { gte: new Date(query.start), lte: new Date(query.end) };
    const [websites, traffic, leads, orders, signalsBySite] = await Promise.all([
      this.prisma.website.findMany({ select: { id: true, name: true } }),
      this.prisma.gscDailyTraffic.groupBy({
        by: ['websiteId'],
        where: { date: range },
        _sum: { clicks: true },
      }),
      this.prisma.lead.groupBy({
        by: ['websiteId'],
        where: { AND: this.leadOrderConditions(user, query) },
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['websiteId'],
        where: { AND: this.leadOrderConditions(user, query) },
        _count: { _all: true },
      }),
      this.signals.countBySite(query),
    ]);
    const clicksBySite = new Map(traffic.map((t) => [t.websiteId, t._sum.clicks ?? 0]));
    const leadsBySite = new Map(leads.map((l) => [l.websiteId, l._count._all]));
    const ordersBySite = new Map(orders.map((o) => [o.websiteId, o._count._all]));

    return websites.map((site) => {
      const clicks = clicksBySite.get(site.id) ?? 0;
      const leadCount = leadsBySite.get(site.id) ?? 0;
      const orderCount = ordersBySite.get(site.id) ?? 0;
      return {
        websiteId: site.id,
        websiteName: site.name,
        clicks,
        // null = website chưa gắn mã đo, khác với 0 = đã gắn nhưng chưa có ai liên hệ.
        signalCount: signalsBySite.get(site.id) ?? null,
        leadCount,
        orderCount,
        leadRate: pct(leadCount, clicks),
        orderRate: pct(orderCount, leadCount),
        totalRate: pct(orderCount, clicks),
      };
    });
  }

  /**
   * Toàn bộ dữ liệu trang Tổng quan trong 1 request (trước đây 5 request song song, vượt giới hạn
   * 6 kết nối HTTP/1.1 của trình duyệt khi cộng thêm các request khác của trang). Chỉ tính biểu đồ
   * xu hướng đang hiển thị: theo từng website khi xem tất cả, hoặc theo 1 website khi đã chọn.
   */
  async overview(user: JwtPayload, query: DashboardQuery & { prevStart: string; prevEnd: string }) {
    const { prevStart, prevEnd, ...current } = query;
    const [summary, previous, trend, trendByWebsite, byWebsite, signals, sinceBySite] = await Promise.all([
      this.summary(user, current),
      this.summary(user, { ...current, start: prevStart, end: prevEnd }),
      current.websiteId ? this.trend(user, current) : null,
      current.websiteId ? null : this.trendByWebsite(current),
      this.byWebsite(user, { start: current.start, end: current.end, salesRepId: current.salesRepId }),
      this.signals.report(current),
      this.trafficSinceBySite(current.websiteId),
    ]);
    const trafficSince = earliestDate(sinceBySite.values()) ?? null;
    return { summary, previous, trafficSince, trend, trendByWebsite, byWebsite, signals };
  }

  /** Ngày đầu tiên có số liệu GSC của từng website (website chưa có số liệu thì không có trong Map). */
  private async trafficSinceBySite(websiteId?: string): Promise<Map<string, string>> {
    const rows = await this.prisma.gscDailyTraffic.groupBy({
      by: ['websiteId'],
      where: { websiteId },
      _min: { date: true },
    });
    return new Map(rows.flatMap((r) => (r._min.date ? [[r.websiteId, r._min.date.toISOString().slice(0, 10)]] : [])));
  }

  private sumClicks(query: DashboardQuery) {
    return this.prisma.gscDailyTraffic
      .aggregate({
        where: {
          websiteId: query.websiteId,
          date: { gte: new Date(query.start), lte: new Date(query.end) },
        },
        _sum: { clicks: true },
      })
      .then((r) => r._sum.clicks ?? 0);
  }

  private countLeads(user: JwtPayload, query: DashboardQuery) {
    return this.prisma.lead.count({ where: { AND: this.leadOrderConditions(user, query) } });
  }

  private countOrders(user: JwtPayload, query: DashboardQuery) {
    return this.prisma.order.count({ where: { AND: this.leadOrderConditions(user, query) } });
  }

  /** Điều kiện chung cho Lead/Order: scope theo vai trò + bộ lọc, mỗi phần một object riêng trong AND. */
  private leadOrderConditions(user: JwtPayload, query: Partial<DashboardQuery> & { start: string; end: string }) {
    return [
      leadOrderScope(user),
      { deletedAt: null },
      query.websiteId ? { websiteId: query.websiteId } : {},
      query.salesRepId ? { salesRepId: query.salesRepId } : {},
      { date: { gte: new Date(query.start), lte: new Date(query.end) } },
    ];
  }
}

function sumByDate<T extends { date: Date }>(rows: T[], value: (row: T) => number): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = row.date.toISOString().slice(0, 10);
    map.set(key, (map.get(key) ?? 0) + value(row));
  }
  return map;
}

function pct(a: number, b: number): number {
  return b === 0 ? 0 : (a / b) * 100;
}
