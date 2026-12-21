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
    signalEvent: { createMany: vi.fn().mockResolvedValue({ count: 1 }), groupBy: vi.fn() },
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

describe('RateLimiter', () => {
  it('mở lại sau 1 phút', () => {
    const limiter = new RateLimiter();
    expect(limiter.allow('a', 1, 0)).toBe(true);
    expect(limiter.allow('a', 1, 59_999)).toBe(false);
    expect(limiter.allow('a', 1, 60_000)).toBe(true);
  });
});
