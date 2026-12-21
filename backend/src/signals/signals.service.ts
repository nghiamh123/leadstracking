import { ForbiddenException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizeDomain } from '../common/domain.js';
import { addDays, fromVnDateTime } from '../common/vn-time.js';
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
  /** Số website (trong phạm vi đang xem) đã từng gửi tín hiệu về. 0 = chưa gắn mã ở đâu cả. */
  connectedSites: number;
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

  async report(query: SignalRange): Promise<SignalReport> {
    const where = rangeWhere(query);
    const [first, byType, bySource, pages] = await Promise.all([
      this.firstSignalBySite(query.websiteId),
      this.prisma.signalEvent.groupBy({ by: ['type'], where, _count: { _all: true } }),
      this.prisma.signalEvent.groupBy({ by: ['source'], where, _count: { _all: true } }),
      this.prisma.signalEvent.groupBy({
        by: ['websiteId', 'landingPath'],
        where,
        _count: { _all: true },
        orderBy: [{ _count: { landingPath: 'desc' } }, { landingPath: 'asc' }],
        take: TOP_PAGES,
      }),
    ]);
    const firstDates = [...first.values()].map((d) => d.getTime());
    return {
      total: byType.reduce((sum, r) => sum + r._count._all, 0),
      connectedSites: first.size,
      since: firstDates.length ? new Date(Math.min(...firstDates)) : null,
      byType: byType.map((r) => ({ type: r.type, count: r._count._all })).sort(byCountDesc),
      bySource: bySource.map((r) => ({ source: r.source, count: r._count._all })).sort(byCountDesc),
      topPages: pages.map((r) => ({
        websiteId: r.websiteId,
        landingPath: r.landingPath,
        count: r._count._all,
      })),
    };
  }

  /** Số tín hiệu theo website; website chưa từng gửi tín hiệu thì KHÔNG có trong Map (khác với 0). */
  async countBySite(range: Omit<SignalRange, 'websiteId'>): Promise<Map<string, number>> {
    const [first, counts] = await Promise.all([
      this.firstSignalBySite(),
      this.prisma.signalEvent.groupBy({
        by: ['websiteId'],
        where: rangeWhere(range),
        _count: { _all: true },
      }),
    ]);
    const bySite = new Map(counts.map((c) => [c.websiteId, c._count._all]));
    return new Map([...first.keys()].map((id) => [id, bySite.get(id) ?? 0]));
  }

  /** Website nào đã gắn mã đo + tín hiệu gần nhất: hiện ở trang Quản trị → Website. */
  async statusByWebsite() {
    const rows = await this.prisma.signalEvent.groupBy({
      by: ['websiteId'],
      _max: { occurredAt: true },
      _count: { _all: true },
    });
    return rows.map((r) => ({
      websiteId: r.websiteId,
      lastEventAt: r._max.occurredAt,
      eventCount: r._count._all,
    }));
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
