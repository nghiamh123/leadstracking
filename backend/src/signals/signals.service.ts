import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SignalSource, SignalType } from '../generated/prisma/enums.js';

const TOP_PAGES = 10;

export interface SignalRange {
  start: string;
  end: string;
  websiteId?: string;
}

export interface SignalReport {
  total: number;
  /** Số website (trong phạm vi đang xem) đã từng có tín hiệu. 0 = chưa đo được ở đâu cả. */
  connectedSites: number;
  /** Ngày đầu tiên có tín hiệu - trước mốc này không có số liệu, không phải là "không có khách". */
  since: Date | null;
  byType: { type: SignalType; count: number }[];
  bySource: { source: SignalSource; count: number }[];
  topPages: { websiteId: string; landingPath: string; count: number }[];
}

@Injectable()
export class SignalsService {
  constructor(private prisma: PrismaService) {}

  async report(query: SignalRange): Promise<SignalReport> {
    const where = rangeWhere(query);
    const [first, byType, bySource, pages] = await Promise.all([
      this.firstDateBySite(query.websiteId),
      this.prisma.ga4SignalDaily.groupBy({ by: ['type'], where, _sum: { count: true } }),
      this.prisma.ga4SignalDaily.groupBy({ by: ['source'], where, _sum: { count: true } }),
      this.prisma.ga4SignalDaily.groupBy({
        by: ['websiteId', 'landingPath'],
        where: { ...where, landingPath: { not: '' } },
        _sum: { count: true },
        orderBy: [{ _sum: { count: 'desc' } }, { landingPath: 'asc' }],
        take: TOP_PAGES,
      }),
    ]);

    const types = byType.map((r) => ({ type: r.type, count: r._sum.count ?? 0 })).sort(byCountDesc);
    return {
      total: types.reduce((sum, r) => sum + r.count, 0),
      connectedSites: first.size,
      since: first.size ? new Date(Math.min(...[...first.values()].map((d) => d.getTime()))) : null,
      byType: types,
      bySource: bySource.map((r) => ({ source: r.source, count: r._sum.count ?? 0 })).sort(byCountDesc),
      topPages: pages.map((r) => ({
        websiteId: r.websiteId,
        landingPath: r.landingPath,
        count: r._sum.count ?? 0,
      })),
    };
  }

  /** Số tín hiệu theo website; website chưa từng có tín hiệu thì KHÔNG có trong Map (khác với 0). */
  async countBySite(range: Omit<SignalRange, 'websiteId'>): Promise<Map<string, number>> {
    const [first, counts] = await Promise.all([
      this.firstDateBySite(),
      this.prisma.ga4SignalDaily.groupBy({
        by: ['websiteId'],
        where: rangeWhere(range),
        _sum: { count: true },
      }),
    ]);
    const bySite = new Map(counts.map((r) => [r.websiteId, r._sum.count ?? 0]));
    return new Map([...first.keys()].map((id) => [id, bySite.get(id) ?? 0]));
  }

  /** Website nào đã có số GA4 + ngày gần nhất có tín hiệu: hiện ở trang Quản trị → Website. */
  async statusByWebsite() {
    const rows = await this.prisma.ga4SignalDaily.groupBy({ by: ['websiteId'], _max: { date: true } });
    return rows.map((r) => ({
      websiteId: r.websiteId,
      ga4LastDate: r._max.date?.toISOString().slice(0, 10) ?? null,
    }));
  }

  private async firstDateBySite(websiteId?: string): Promise<Map<string, Date>> {
    const rows = await this.prisma.ga4SignalDaily.groupBy({
      by: ['websiteId'],
      where: { websiteId },
      _min: { date: true },
    });
    return new Map(rows.map((r) => [r.websiteId, r._min.date!]));
  }
}

/** GA4 đã chia sẵn theo ngày (cột kiểu DATE), so sánh thẳng với ngày đang chọn. */
function rangeWhere({ start, end, websiteId }: SignalRange) {
  return { websiteId, date: { gte: new Date(start), lte: new Date(end) } };
}

function byCountDesc(a: { count: number }, b: { count: number }) {
  return b.count - a.count;
}
