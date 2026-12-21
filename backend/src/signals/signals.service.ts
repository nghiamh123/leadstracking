import { ForbiddenException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizeDomain } from '../common/domain.js';
import { addDays, fromVnDateTime, vnDate } from '../common/vn-time.js';
import type { SignalSource, SignalType } from '../generated/prisma/enums.js';
import { classifySource } from './classify-source.js';
import { RateLimiter } from './rate-limiter.js';
import type { IngestSignalDto } from './dto/ingest-signal.dto.js';

const MAX_PER_IP_PER_MINUTE = 20;
const MAX_PER_SITE_PER_MINUTE = 300;
const TOP_PAGES = 10;
const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|preview|curl|wget|python|axios/i;
const LOOPBACK_IP = /^(::1|(::ffff:)?127\.)/;

export interface SignalRange {
  start: string;
  end: string;
  websiteId?: string;
}

export interface SignalReport {
  total: number;
  /** Số website (trong phạm vi đang xem) đã từng có tín hiệu, từ lt.js hoặc GA4. 0 = chưa đo được ở đâu cả. */
  connectedSites: number;
  /** Trong đó, số website có số liệu lấy từ GA4 trong khoảng đang xem (GA4 không đếm được lượt bấm gọi). */
  ga4Sites: number;
  /** Tín hiệu đầu tiên nhận được - trước mốc này không có số liệu, không phải là "không có khách". */
  since: Date | null;
  byType: { type: SignalType; count: number }[];
  bySource: { source: SignalSource; count: number }[];
  topPages: { websiteId: string; landingPath: string; count: number }[];
}

@Injectable()
export class SignalsService {
  private limiter = new RateLimiter();

  constructor(private prisma: PrismaService) {}

  async ingest(dto: IngestSignalDto, req: { origin?: string; ip?: string; userAgent?: string }): Promise<void> {
    // Không biết IP thật (nginx chưa gửi X-Forwarded-For) thì mọi khách đều là 127.0.0.1:
    // bỏ hạn mức theo IP, chỉ còn hạn mức theo website, để không chặn nhầm khách thật.
    const ipKnown = !!req.ip && !LOOPBACK_IP.test(req.ip);
    if (ipKnown && !this.limiter.allow(`ip:${req.ip}`, MAX_PER_IP_PER_MINUTE)) throw tooMany();

    const website = await this.prisma.website.findUnique({
      where: { id: dto.site },
      select: { id: true, domain: true },
    });
    // Cùng một thông báo cho mã sai và sai tên miền, để không dò được mã nào có thật.
    if (!website || !originMatches(req.origin, website.domain)) {
      throw new ForbiddenException('Mã website hoặc tên miền không khớp');
    }
    if (!this.limiter.allow(`site:${website.id}`, MAX_PER_SITE_PER_MINUTE)) throw tooMany();
    if (!req.userAgent || BOT_UA.test(req.userAgent)) return;

    await this.prisma.signalEvent.createMany({
      data: [
        {
          websiteId: website.id,
          type: dto.type,
          pagePath: stripQuery(dto.page),
          landingPath: stripQuery(dto.landing),
          source: classifySource({ ...dto, siteDomain: website.domain }),
          referrerHost: dto.referrerHost ? normalizeDomain(dto.referrerHost) : null,
          utmSource: dto.utmSource || null,
          utmMedium: dto.utmMedium || null,
          utmCampaign: dto.utmCampaign || null,
          sessionId: dto.session,
        },
      ],
      // Bấm lại cùng kênh trong một lượt ghé thăm: unique (website, session, type) bỏ qua bản trùng.
      skipDuplicates: true,
    });
  }

  /**
   * Hai nguồn: lt.js (từng lượt) và GA4 (số tổng theo ngày). Website đã gắn lt.js thì từ ngày đó chỉ dùng
   * lt.js, trước đó dùng GA4 - nếu không, một lượt bấm Zalo sẽ bị đếm hai lần.
   */
  async report(query: SignalRange): Promise<SignalReport> {
    const { ltFirst, ga4First, ga4Cutover } = await this.coverage(query.websiteId);
    const where = rangeWhere(query);
    const ga4Where = { ...ga4RangeWhere(query), ...ga4Cutover };
    const [byType, bySource, pages, ga4ByType, ga4BySource, ga4Pages] = await Promise.all([
      this.prisma.signalEvent.groupBy({ by: ['type'], where, _count: { _all: true } }),
      this.prisma.signalEvent.groupBy({ by: ['source'], where, _count: { _all: true } }),
      this.prisma.signalEvent.groupBy({ by: ['websiteId', 'landingPath'], where, _count: { _all: true } }),
      this.prisma.ga4SignalDaily.groupBy({ by: ['type'], where: ga4Where, _sum: { count: true } }),
      this.prisma.ga4SignalDaily.groupBy({ by: ['source'], where: ga4Where, _sum: { count: true } }),
      this.prisma.ga4SignalDaily.groupBy({
        by: ['websiteId', 'landingPath'],
        where: { ...ga4Where, landingPath: { not: '' } },
        _sum: { count: true },
      }),
    ]);

    const types = tally([...byType, ...ga4ByType], (r) => r.type);
    const sources = tally([...bySource, ...ga4BySource], (r) => r.source);
    const topPages = tally([...pages, ...ga4Pages], (r) => JSON.stringify([r.websiteId, r.landingPath]));
    const firstDates = [...ltFirst.values(), ...ga4First.values()].map((d) => d.getTime());
    return {
      total: [...types.values()].reduce((sum, count) => sum + count, 0),
      connectedSites: new Set([...ltFirst.keys(), ...ga4First.keys()]).size,
      ga4Sites: [...ga4First.keys()].filter((id) => {
        const lt = ltFirst.get(id);
        return !lt || vnDate(lt) > query.start;
      }).length,
      since: firstDates.length ? new Date(Math.min(...firstDates)) : null,
      byType: [...types].map(([type, count]) => ({ type, count })).sort(byCountDesc),
      bySource: [...sources].map(([source, count]) => ({ source, count })).sort(byCountDesc),
      topPages: [...topPages]
        .map(([key, count]) => {
          const [websiteId, landingPath] = JSON.parse(key) as [string, string];
          return { websiteId, landingPath, count };
        })
        .sort((a, b) => byCountDesc(a, b) || a.landingPath.localeCompare(b.landingPath))
        .slice(0, TOP_PAGES),
    };
  }

  /** Số tín hiệu theo website; website chưa từng có tín hiệu thì KHÔNG có trong Map (khác với 0). */
  async countBySite(range: Omit<SignalRange, 'websiteId'>): Promise<Map<string, number>> {
    const { ltFirst, ga4First, ga4Cutover } = await this.coverage();
    const [counts, ga4Counts] = await Promise.all([
      this.prisma.signalEvent.groupBy({
        by: ['websiteId'],
        where: rangeWhere(range),
        _count: { _all: true },
      }),
      this.prisma.ga4SignalDaily.groupBy({
        by: ['websiteId'],
        where: { ...ga4RangeWhere(range), ...ga4Cutover },
        _sum: { count: true },
      }),
    ]);
    const bySite = tally([...counts, ...ga4Counts], (r) => r.websiteId);
    return new Map([...ltFirst.keys(), ...ga4First.keys()].map((id) => [id, bySite.get(id) ?? 0]));
  }

  /** Website nào đã gắn mã đo / có số GA4 + tín hiệu gần nhất: hiện ở trang Quản trị → Website. */
  async statusByWebsite() {
    const [events, ga4] = await Promise.all([
      this.prisma.signalEvent.groupBy({
        by: ['websiteId'],
        _max: { occurredAt: true },
        _count: { _all: true },
      }),
      this.prisma.ga4SignalDaily.groupBy({ by: ['websiteId'], _max: { date: true } }),
    ]);
    const eventsBySite = new Map(events.map((r) => [r.websiteId, r]));
    const ga4BySite = new Map(ga4.map((r) => [r.websiteId, r._max.date]));
    return [...new Set([...eventsBySite.keys(), ...ga4BySite.keys()])].map((websiteId) => ({
      websiteId,
      lastEventAt: eventsBySite.get(websiteId)?._max.occurredAt ?? null,
      eventCount: eventsBySite.get(websiteId)?._count._all ?? 0,
      ga4LastDate: ga4BySite.get(websiteId)?.toISOString().slice(0, 10) ?? null,
    }));
  }

  /** Mỗi website có số liệu từ khi nào ở từng nguồn, và điều kiện bỏ phần GA4 đã được lt.js thay thế. */
  private async coverage(websiteId?: string) {
    const ltFirst = await this.firstSignalBySite(websiteId);
    const ga4Cutover = {
      NOT: [...ltFirst].map(([id, first]) => ({ websiteId: id, date: { gte: new Date(vnDate(first)) } })),
    };
    const ga4Rows = await this.prisma.ga4SignalDaily.groupBy({
      by: ['websiteId'],
      where: { websiteId, ...ga4Cutover },
      _min: { date: true },
    });
    return { ltFirst, ga4Cutover, ga4First: new Map(ga4Rows.map((r) => [r.websiteId, r._min.date!])) };
  }

  private async firstSignalBySite(websiteId?: string): Promise<Map<string, Date>> {
    const rows = await this.prisma.signalEvent.groupBy({
      by: ['websiteId'],
      where: { websiteId },
      _min: { occurredAt: true },
    });
    return new Map(rows.map((r) => [r.websiteId, r._min.occurredAt!]));
  }
}

/** Khoảng ngày theo giờ VN, tính hết ngày cuối. */
function rangeWhere({ start, end, websiteId }: SignalRange) {
  return {
    websiteId,
    occurredAt: { gte: fromVnDateTime(start, '00:00'), lt: addDays(fromVnDateTime(end, '00:00'), 1) },
  };
}

/** GA4 đã chia sẵn theo ngày (cột kiểu DATE), so sánh thẳng với ngày đang chọn. */
function ga4RangeWhere({ start, end, websiteId }: SignalRange) {
  return { websiteId, date: { gte: new Date(start), lte: new Date(end) } };
}

/** Cộng số tín hiệu theo khoá, gộp dòng của lt.js (_count) với dòng của GA4 (_sum). */
function tally<R extends { _count?: { _all: number }; _sum?: { count: number | null } }, K>(
  rows: R[],
  keyOf: (row: R) => K,
): Map<K, number> {
  const totals = new Map<K, number>();
  for (const row of rows) {
    const count = row._count?._all ?? row._sum?.count ?? 0;
    totals.set(keyOf(row), (totals.get(keyOf(row)) ?? 0) + count);
  }
  return totals;
}

function originMatches(origin: string | undefined, siteDomain: string): boolean {
  if (!origin) return false;
  const host = normalizeDomain(origin);
  const site = normalizeDomain(siteDomain);
  return host === site || host.endsWith(`.${site}`);
}

function stripQuery(path: string): string {
  return path.replace(/[?#].*$/, '');
}

function byCountDesc(a: { count: number }, b: { count: number }) {
  return b.count - a.count;
}

function tooMany() {
  return new HttpException('Gửi quá nhiều tín hiệu, thử lại sau', HttpStatus.TOO_MANY_REQUESTS);
}
