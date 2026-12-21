import { describe, expect, it, vi } from 'vitest';
import { SignalsService } from './signals.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function setup() {
  const prisma = { ga4SignalDaily: { groupBy: vi.fn().mockResolvedValue([]) } };
  return { service: new SignalsService(prisma as unknown as PrismaService), groupBy: prisma.ga4SignalDaily.groupBy };
}

const range = { start: '2026-12-01', end: '2026-12-20' };

describe('SignalsService', () => {
  it('countBySite: đã đo nhưng không có tín hiệu trong kỳ = 0; chưa đo được thì không có mặt', async () => {
    const { service, groupBy } = setup();
    groupBy
      .mockResolvedValueOnce([
        { websiteId: 'w1', _min: { date: new Date('2026-07-01') } },
        { websiteId: 'w2', _min: { date: new Date('2026-07-01') } },
      ])
      .mockResolvedValueOnce([{ websiteId: 'w1', _sum: { count: 4 } }]);
    expect([...(await service.countBySite(range))]).toEqual([
      ['w1', 4],
      ['w2', 0],
    ]);
    expect(groupBy.mock.calls[1][0].where.date).toEqual({
      gte: new Date('2026-12-01'),
      lte: new Date('2026-12-20'),
    });
  });

  it('report: tổng, xếp giảm dần, mốc bắt đầu là website có số sớm nhất', async () => {
    const { service, groupBy } = setup();
    groupBy
      .mockResolvedValueOnce([
        { websiteId: 'w1', _min: { date: new Date('2026-08-01') } },
        { websiteId: 'w2', _min: { date: new Date('2026-07-01') } },
      ])
      .mockResolvedValueOnce([
        { type: 'form', _sum: { count: 2 } },
        { type: 'zalo', _sum: { count: 7 } },
      ])
      .mockResolvedValueOnce([
        { source: 'ads', _sum: { count: 1 } },
        { source: 'organic', _sum: { count: 8 } },
      ])
      .mockResolvedValueOnce([{ websiteId: 'w1', landingPath: '/a', _sum: { count: 5 } }]);
    expect(await service.report(range)).toEqual({
      total: 9,
      connectedSites: 2,
      since: new Date('2026-07-01'),
      byType: [
        { type: 'zalo', count: 7 },
        { type: 'form', count: 2 },
      ],
      bySource: [
        { source: 'organic', count: 8 },
        { source: 'ads', count: 1 },
      ],
      topPages: [{ websiteId: 'w1', landingPath: '/a', count: 5 }],
    });
    // Trang GA4 không biết tên vẫn nằm trong tổng nhưng không đứng trong danh sách trang.
    expect(groupBy.mock.calls[3][0].where.landingPath).toEqual({ not: '' });
  });

  it('report khi chưa có số liệu nào', async () => {
    const { service } = setup();
    expect(await service.report(range)).toMatchObject({ total: 0, connectedSites: 0, since: null });
  });

  it('statusByWebsite trả ngày gần nhất có tín hiệu', async () => {
    const { service, groupBy } = setup();
    groupBy.mockResolvedValueOnce([{ websiteId: 'w1', _max: { date: new Date('2026-12-20') } }]);
    expect(await service.statusByWebsite()).toEqual([{ websiteId: 'w1', ga4LastDate: '2026-12-20' }]);
  });
});
