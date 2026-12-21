import { describe, expect, it, vi } from 'vitest';
import { Ga4SyncService } from './ga4-sync.service.js';
import { ga4ChannelToSource } from './ga4-channel.js';
import type { IngestGa4Dto } from './dto/ingest-ga4.dto.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function setup() {
  const prisma = {
    website: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'w1', domain: 'https://www.GomSu.vn/' },
        { id: 'w2', domain: 'quatang.vn' },
      ]),
    },
    ga4SignalDaily: { deleteMany: vi.fn(), createMany: vi.fn() },
    syncLog: { create: vi.fn() },
    $transaction: vi.fn((ops: unknown[]) => Promise.all(ops)),
  };
  return { service: new Ga4SyncService(prisma as unknown as PrismaService), prisma };
}

const row = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-10',
  type: 'zalo',
  channel: 'Organic Search',
  landingPage: '/in-keo-lua',
  sessions: 3,
  ...over,
});
const dto = (rows: object[], over: object = {}) =>
  ({ domain: 'gomsu.vn', rangeStart: '2026-12-01', rangeEnd: '2026-12-20', rows, ...over }) as IngestGa4Dto;

describe('Ga4SyncService', () => {
  it('thay toàn bộ số cũ trong khoảng ngày của đúng website, ghi nhật ký', async () => {
    const { service, prisma } = setup();
    expect(await service.ingest(dto([row()]))).toEqual({ ok: true, websiteId: 'w1', rows: 1 });
    expect(prisma.ga4SignalDaily.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'w1', date: { gte: new Date('2026-12-01'), lte: new Date('2026-12-20') } },
    });
    expect(prisma.ga4SignalDaily.createMany.mock.calls[0][0].data).toEqual([
      {
        websiteId: 'w1',
        date: new Date('2026-12-10'),
        type: 'zalo',
        source: 'organic',
        landingPath: '/in-keo-lua',
        count: 3,
      },
    ]);
    expect(prisma.syncLog.create.mock.calls[0][0].data).toMatchObject({
      scope: 'signals',
      status: 'success',
      rows: 1,
    });
  });

  it('gộp các dòng quy về cùng nguồn và trang, để không vi phạm khoá duy nhất', async () => {
    const { service, prisma } = setup();
    await service.ingest(
      dto([
        row({ channel: 'Direct', sessions: 2 }),
        row({ channel: 'Unassigned', sessions: 1 }),
        row({ landingPage: '(not set)', sessions: 4 }),
        row({ landingPage: '', sessions: 1 }),
      ]),
    );
    const { data } = prisma.ga4SignalDaily.createMany.mock.calls[0][0];
    expect(data.map((d: { source: string; landingPath: string; count: number }) => [d.source, d.landingPath, d.count])).toEqual([
      ['direct', '/in-keo-lua', 3],
      ['organic', '', 5],
    ]);
  });

  it('không có lượt liên hệ nào: vẫn xoá số cũ và báo thành công', async () => {
    const { service, prisma } = setup();
    expect(await service.ingest(dto([]))).toMatchObject({ rows: 0 });
    expect(prisma.ga4SignalDaily.deleteMany).toHaveBeenCalled();
  });

  it.each([
    ['ngày ngoài khoảng', dto([row({ date: '2026-12-21' })])],
    ['ngày không có thật', dto([row({ date: '2026-12-32' })])],
    ['khoảng ngày ngược', dto([], { rangeStart: '2026-12-21' })],
  ])('từ chối %s, không đụng số cũ', async (_name, body) => {
    const { service, prisma } = setup();
    await expect(service.ingest(body)).rejects.toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('tên miền không có trong app → 404', async () => {
    const { service } = setup();
    await expect(service.ingest(dto([], { domain: 'evilgomsu.vn' }))).rejects.toMatchObject({ status: 404 });
  });

  it('DB lỗi → ghi nhật ký failed và ném lỗi ra', async () => {
    const { service, prisma } = setup();
    prisma.$transaction.mockRejectedValue(new Error('db down'));
    await expect(service.ingest(dto([row()]))).rejects.toThrow('db down');
    expect(prisma.syncLog.create.mock.calls[0][0].data).toMatchObject({ status: 'failed', message: 'db down' });
  });
});

describe('ga4ChannelToSource', () => {
  it.each([
    ['Organic Search', 'organic'],
    ['Organic Shopping', 'organic'],
    ['Paid Search', 'ads'],
    ['Paid Social', 'ads'],
    ['Cross-network', 'ads'],
    ['Display', 'ads'],
    ['Organic Social', 'social'],
    ['Organic Video', 'social'],
    ['Referral', 'referral'],
    ['AI Assistant', 'referral'],
    ['Direct', 'direct'],
    ['Unassigned', 'direct'],
    ['(not set)', 'direct'],
  ])('%s → %s', (channel, source) => {
    expect(ga4ChannelToSource(channel)).toBe(source);
  });
});
