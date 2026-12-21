import { describe, expect, it, vi } from 'vitest';
import { SignalsService } from './signals.service.js';
import { parseSignal } from './parse-signal.js';
import { RateLimiter } from './rate-limiter.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const valid = {
  site: 'w1',
  type: 'zalo',
  page: '/lien-he',
  landing: '/gom-su',
  session: 'abcdef1234567890',
};
const chrome = 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile';
const from = (over: Record<string, unknown> = {}) => ({
  origin: 'https://gomsu.vn',
  ip: '1.2.3.4',
  userAgent: chrome,
  ...over,
});

function setup() {
  const prisma = {
    website: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === 'w1' ? { id: 'w1', domain: 'https://www.GomSu.vn' } : null),
      ),
    },
    signalEvent: { createMany: vi.fn().mockResolvedValue({ count: 1 }), groupBy: vi.fn().mockResolvedValue([]) },
    ga4SignalDaily: { groupBy: vi.fn().mockResolvedValue([]) },
  };
  return { service: new SignalsService(prisma as unknown as PrismaService), prisma };
}

describe('parseSignal', () => {
  it('nhận JSON dạng text/plain', () => {
    expect(parseSignal(JSON.stringify(valid))).toMatchObject(valid);
  });

  it('bỏ trường lạ, không lưu dữ liệu thừa do website gửi', () => {
    expect(parseSignal({ ...valid, phone: '0901234567' })).not.toHaveProperty('phone');
  });

  it.each([
    ['không phải JSON', '{oops'],
    ['rỗng', undefined],
    ['mảng', '[]'],
    ['loại lạ', { ...valid, type: 'sms' }],
    ['trang không phải đường dẫn', { ...valid, page: 'https://x.vn/' }],
    ['session có ký tự lạ', { ...valid, session: "a'; DROP TABLE" }],
    ['thiếu site', { ...valid, site: undefined }],
  ])('từ chối: %s', (_name, body) => {
    expect(() => parseSignal(body)).toThrow();
  });
});

describe('SignalsService.ingest', () => {
  it('ghi tín hiệu, bỏ query string, để DB bỏ qua lần bấm lặp', async () => {
    const { service, prisma } = setup();
    await service.ingest(
      parseSignal({ ...valid, landing: '/gom-su?email=a@x.vn', referrerHost: 'www.google.com' }),
      from(),
    );
    const arg = prisma.signalEvent.createMany.mock.calls[0][0];
    expect(arg.skipDuplicates).toBe(true);
    expect(arg.data[0]).toMatchObject({
      websiteId: 'w1',
      type: 'zalo',
      landingPath: '/gom-su',
      source: 'organic',
      referrerHost: 'google.com',
    });
    expect(JSON.stringify(arg)).not.toContain('1.2.3.4');
  });

  it.each([
    ['tên miền khác', { origin: 'https://evil.vn' }],
    ['tên miền ghép đuôi', { origin: 'https://evilgomsu.vn' }],
    ['không có Origin', { origin: undefined }],
  ])('chặn %s', async (_name, over) => {
    const { service, prisma } = setup();
    await expect(service.ingest(parseSignal(valid), from(over))).rejects.toMatchObject({ status: 403 });
    expect(prisma.signalEvent.createMany).not.toHaveBeenCalled();
  });

  it('mã website sai trả cùng lỗi với sai tên miền', async () => {
    const { service } = setup();
    await expect(service.ingest(parseSignal({ ...valid, site: 'nope' }), from())).rejects.toMatchObject({
      status: 403,
    });
  });

  it.each(['Mozilla/5.0 (compatible; Googlebot/2.1)', 'HeadlessChrome/130', undefined])(
    'bỏ qua bot %s, không báo lỗi',
    async (userAgent) => {
      const { service, prisma } = setup();
      await service.ingest(parseSignal(valid), from({ userAgent }));
      expect(prisma.signalEvent.createMany).not.toHaveBeenCalled();
    },
  );

  it('chặn một IP gửi dồn dập, không ảnh hưởng IP khác', async () => {
    const { service } = setup();
    const dto = parseSignal(valid);
    for (let i = 0; i < 20; i++) await service.ingest(dto, from());
    await expect(service.ingest(dto, from())).rejects.toMatchObject({ status: 429 });
    await expect(service.ingest(dto, from({ ip: '5.6.7.8' }))).resolves.toBeUndefined();
  });

  it('không biết IP thật (sau nginx) thì chỉ giới hạn theo website', async () => {
    const { service } = setup();
    const dto = parseSignal(valid);
    for (let i = 0; i < 300; i++) await service.ingest(dto, from({ ip: '::ffff:127.0.0.1' }));
    await expect(service.ingest(dto, from({ ip: '::ffff:127.0.0.1' }))).rejects.toMatchObject({ status: 429 });
  });
});

describe('SignalsService số liệu', () => {
  it('countBySite: website đã gắn mã nhưng không có tín hiệu trong kỳ = 0; chưa gắn thì không có mặt', async () => {
    const { service, prisma } = setup();
    prisma.signalEvent.groupBy
      .mockResolvedValueOnce([
        { websiteId: 'w1', _min: { occurredAt: new Date() } },
        { websiteId: 'w2', _min: { occurredAt: new Date() } },
      ])
      .mockResolvedValueOnce([{ websiteId: 'w1', _count: { _all: 4 } }]);
    const counts = await service.countBySite({ start: '2026-12-01', end: '2026-12-02' });
    expect([...counts]).toEqual([
      ['w1', 4],
      ['w2', 0],
    ]);
    // Khoảng ngày tính theo giờ VN, hết ngày cuối.
    expect(prisma.signalEvent.groupBy.mock.calls[1][0].where.occurredAt).toEqual({
      gte: new Date('2026-11-30T17:00:00Z'),
      lt: new Date('2026-12-02T17:00:00Z'),
    });
  });
});

describe('SignalsService gộp GA4', () => {
  const range = { start: '2026-12-01', end: '2026-12-20' };

  it('website chỉ có GA4 vẫn có số liệu; website chưa đo được thì không có mặt', async () => {
    const { service, prisma } = setup();
    prisma.ga4SignalDaily.groupBy
      .mockResolvedValueOnce([{ websiteId: 'w2', _min: { date: new Date('2026-07-01') } }])
      .mockResolvedValueOnce([{ websiteId: 'w2', _sum: { count: 9 } }]);
    expect([...(await service.countBySite(range))]).toEqual([['w2', 9]]);
  });

  it('website đã gắn lt.js: từ ngày gắn (giờ VN) bỏ số GA4 để không đếm hai lần', async () => {
    const { service, prisma } = setup();
    // 18:00 UTC ngày 9 = 01:00 ngày 10 giờ VN.
    prisma.signalEvent.groupBy.mockResolvedValueOnce([
      { websiteId: 'w1', _min: { occurredAt: new Date('2026-12-09T18:00:00Z') } },
    ]);
    await service.countBySite(range);
    const cutover = [{ websiteId: 'w1', date: { gte: new Date('2026-12-10') } }];
    for (const [arg] of prisma.ga4SignalDaily.groupBy.mock.calls) expect(arg.where.NOT).toEqual(cutover);
  });

  it('report cộng hai nguồn theo loại, nguồn khách và trang; mốc bắt đầu là nguồn sớm nhất', async () => {
    const { service, prisma } = setup();
    const lt = (rows: object[]) => rows.map((r) => ({ ...r, _count: { _all: 2 } }));
    const ga4 = (rows: object[]) => rows.map((r) => ({ ...r, _sum: { count: 5 } }));
    prisma.signalEvent.groupBy
      .mockResolvedValueOnce([{ websiteId: 'w1', _min: { occurredAt: new Date('2026-12-10T03:00:00Z') } }])
      .mockResolvedValueOnce(lt([{ type: 'zalo' }, { type: 'call' }]))
      .mockResolvedValueOnce(lt([{ source: 'organic' }, { source: 'ads' }]))
      .mockResolvedValueOnce(lt([{ websiteId: 'w1', landingPath: '/a' }, { websiteId: 'w1', landingPath: '/b' }]));
    prisma.ga4SignalDaily.groupBy
      .mockResolvedValueOnce([
        { websiteId: 'w1', _min: { date: new Date('2026-07-01') } },
        { websiteId: 'w2', _min: { date: new Date('2026-08-01') } },
      ])
      .mockResolvedValueOnce(ga4([{ type: 'zalo' }]))
      .mockResolvedValueOnce(ga4([{ source: 'organic' }]))
      .mockResolvedValueOnce(ga4([{ websiteId: 'w1', landingPath: '/b' }]));
    expect(await service.report(range)).toEqual({
      total: 9,
      connectedSites: 2,
      ga4Sites: 2,
      since: new Date('2026-07-01'),
      byType: [
        { type: 'zalo', count: 7 },
        { type: 'call', count: 2 },
      ],
      bySource: [
        { source: 'organic', count: 7 },
        { source: 'ads', count: 2 },
      ],
      topPages: [
        { websiteId: 'w1', landingPath: '/b', count: 7 },
        { websiteId: 'w1', landingPath: '/a', count: 2 },
      ],
    });
  });

  it('ga4Sites không tính website đã chuyển hẳn sang lt.js trước khoảng đang xem', async () => {
    const { service, prisma } = setup();
    prisma.signalEvent.groupBy.mockResolvedValueOnce([
      { websiteId: 'w1', _min: { occurredAt: new Date('2026-11-20T03:00:00Z') } },
    ]);
    prisma.ga4SignalDaily.groupBy.mockResolvedValueOnce([
      { websiteId: 'w1', _min: { date: new Date('2026-07-01') } },
    ]);
    expect(await service.report(range)).toMatchObject({ connectedSites: 1, ga4Sites: 0 });
  });

  it('statusByWebsite: phân biệt website có lt.js và website chỉ có GA4', async () => {
    const { service, prisma } = setup();
    const at = new Date('2026-12-19T03:00:00Z');
    prisma.signalEvent.groupBy.mockResolvedValueOnce([
      { websiteId: 'w1', _max: { occurredAt: at }, _count: { _all: 4 } },
    ]);
    prisma.ga4SignalDaily.groupBy.mockResolvedValueOnce([
      { websiteId: 'w2', _max: { date: new Date('2026-12-20') } },
    ]);
    expect(await service.statusByWebsite()).toEqual([
      { websiteId: 'w1', lastEventAt: at, eventCount: 4, ga4LastDate: null },
      { websiteId: 'w2', lastEventAt: null, eventCount: 0, ga4LastDate: '2026-12-20' },
    ]);
  });
});

describe('RateLimiter', () => {
  it('mở lại sau 1 phút', () => {
    const limiter = new RateLimiter();
    expect(limiter.allow('a', 1, 0)).toBe(true);
    expect(limiter.allow('a', 1, 59_999)).toBe(false);
    expect(limiter.allow('a', 1, 60_000)).toBe(true);
  });
});
