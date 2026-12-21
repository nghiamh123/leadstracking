import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { HostingStorageService } from './hosting-storage.service.js';
import { cpanelOrigin, siteSizes } from './cpanel-client.js';
import { summarizeStorage, type StorageDay } from './storage-summary.js';
import { encryptSecret, parseSecretKey } from '../common/secret-box.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const KEY_HEX = 'a'.repeat(64);
const MB = 1024 * 1024;
const secret = (plain: string) => encryptSecret(plain, parseSecretKey(KEY_HEX)!);

const domains = {
  main_domain: { domain: 'a.vn', documentroot: '/home/abc/public_html/public' },
  addon_domains: [{ domain: 'b.vn', documentroot: '/home/abc/b.vn' }],
};
const disk = {
  name: '/home/abc',
  contents: [
    { name: 'public_html', contained_usage: 300 * MB },
    { name: 'b.vn', contained_usage: String(50 * MB) },
    { name: 'mail', contained_usage: 10 * MB },
  ],
};
const quota = { megabytes_used: '512.50', megabyte_limit: '2048.00', inodes_used: 1000, inode_limit: 0 };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Giả lập máy chủ cPanel; `override` thay câu trả lời của một API. */
function mockCpanel(override: { quota?: () => Response; disk?: () => Response } = {}) {
  const fetchMock = vi.fn(async (input: string, _init: RequestInit) => {
    if (input.includes('get_quota_info')) return override.quota?.() ?? json({ status: 1, data: quota });
    if (input.includes('domains_data')) return json({ status: 1, data: domains });
    return override.disk?.() ?? json({ cpanelresult: { data: [disk], event: { result: 1 } } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function hosting(id: string, domain: string, extra: object = {}) {
  return {
    id,
    loginUrl: 'https://host.vn:2083/',
    username: 'abc',
    passwordEncrypted: secret('p@ss') as string | null,
    website: { domain },
    ...extra,
  };
}

function setup(rows: object[]) {
  const upsert = vi.fn((args: { where: { hostingId_date: { hostingId: string } }; update: object }) => args);
  const prisma = {
    hostingAccount: { findMany: vi.fn().mockResolvedValue(rows) },
    hostingStorageDaily: { upsert },
    $transaction: vi.fn().mockResolvedValue([]),
  };
  const config = { get: () => KEY_HEX } as unknown as ConfigService;
  const service = new HostingStorageService(prisma as unknown as PrismaService, config);
  const saved = () =>
    Object.fromEntries(upsert.mock.calls.map(([a]) => [a.where.hostingId_date.hostingId, a.update]));
  return { service, saved };
}

afterEach(() => vi.unstubAllGlobals());

describe('cpanelOrigin', () => {
  it.each([
    ['https://host.vn:2083/cpsess1/frontend', 'https://host.vn:2083'],
    ['http://host.vn:2083', null],
    ['https://host.vn:2082', null],
    ['https://web.vn/wp-admin', null],
  ])('%s → %s', (url, expected) => expect(cpanelOrigin(url)).toBe(expected));
});

describe('siteSizes', () => {
  it('lấy thư mục cấp một chứa website, kể cả khi trỏ vào thư mục con public', () => {
    expect([...siteSizes(domains, disk)]).toEqual([
      ['a.vn', 300],
      ['b.vn', 50],
    ]);
  });

  it('hai website nằm chung một thư mục thì không gán số cho web nào', () => {
    const nested = { ...domains, addon_domains: [{ domain: 'b.vn', documentroot: '/home/abc/public_html/b' }] };
    expect(siteSizes(nested, disk).size).toBe(0);
  });

  it('dữ liệu lạ thì trả rỗng, không lỗi', () => {
    expect(siteSizes(null, 'x').size).toBe(0);
  });
});

describe('HostingStorageService', () => {
  it('hai website chung tài khoản: đo một lần, dùng chung mật khẩu, tách dung lượng riêng', async () => {
    const fetchMock = mockCpanel();
    const { service, saved } = setup([
      hosting('h1', 'https://www.a.vn/', { passwordEncrypted: null }),
      hosting('h2', 'b.vn'),
    ]);
    await service.syncAll();

    expect(fetchMock.mock.calls.filter(([url]) => url.includes('get_quota_info'))).toHaveLength(1);
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Basic ${Buffer.from('abc:p@ss').toString('base64')}`);
    expect(saved().h1).toMatchObject({ usedMb: 512.5, limitMb: 2048, inodesUsed: 1000, inodesLimit: null, siteMb: 300 });
    expect(saved().h2).toMatchObject({ usedMb: 512.5, siteMb: 50, error: null });
  });

  it('không lấy được số riêng từng web thì vẫn lưu số của tài khoản', async () => {
    mockCpanel({ disk: () => json({}, 500) });
    const { service, saved } = setup([hosting('h1', 'a.vn')]);
    await service.syncAll();
    expect(saved().h1).toMatchObject({ usedMb: 512.5, siteMb: null, error: null });
  });

  it('sai mật khẩu: chỉ ghi lỗi, không ghi đè số đã đo, không thử thêm lần nào', async () => {
    const fetchMock = mockCpanel({ quota: () => json({}, 401) });
    const { service, saved } = setup([hosting('h1', 'a.vn')]);
    await service.syncAll();
    expect(saved().h1).toEqual({ error: 'Hosting từ chối đăng nhập: kiểm tra lại tài khoản và mật khẩu' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('máy chủ tắt quota (0/0) thì báo không có số liệu, không ghi 0 MB', async () => {
    mockCpanel({ quota: () => json({ status: 1, data: { megabytes_used: '0.00', megabyte_limit: '0.00' } }) });
    const { service, saved } = setup([hosting('h1', 'a.vn')]);
    await service.syncAll();
    expect(saved().h1).toEqual({ error: 'Hosting này không cung cấp số liệu dung lượng' });
  });

  it('một tài khoản lỗi không ảnh hưởng tài khoản khác; bỏ qua link không phải cPanel và chưa có mật khẩu', async () => {
    let calls = 0;
    mockCpanel({ quota: () => (++calls === 1 ? json({}, 503) : json({ status: 1, data: quota })) });
    const { service, saved } = setup([
      hosting('loi', 'a.vn'),
      hosting('ok', 'b.vn', { username: 'khac' }),
      hosting('wp', 'c.vn', { loginUrl: 'https://c.vn/wp-admin' }),
      hosting('chua-co', 'd.vn', { username: 'moi', passwordEncrypted: null }),
    ]);
    await service.syncAll();
    expect(Object.keys(saved()).sort()).toEqual(['loi', 'ok']);
    expect(saved().ok).toMatchObject({ usedMb: 512.5 });
  });

  it('bấm nhiều lần khi đang đo thì chỉ chạy một lượt', async () => {
    const fetchMock = mockCpanel();
    const { service } = setup([hosting('h1', 'a.vn')]);
    await Promise.all([service.syncAll(), service.syncAll()]);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('get_quota_info'))).toHaveLength(1);
  });
});

describe('summarizeStorage', () => {
  const day = (date: string, usedMb: number | null, error: string | null = null): StorageDay => ({
    date: new Date(date),
    usedMb,
    limitMb: 1000,
    siteMb: null,
    inodesUsed: null,
    inodesLimit: null,
    error,
    checkedAt: new Date(`${date}T04:00:00+07:00`),
  });
  const url = 'https://host.vn:2083';

  it('hôm nay lỗi thì vẫn hiện số gần nhất đo được kèm lỗi, và mức tăng từ đầu kỳ', () => {
    const s = summarizeStorage(url, [day('2026-12-01', 100), day('2026-12-20', 160), day('2026-12-21', null, 'lỗi')]);
    expect(s).toMatchObject({
      current: { usedMb: 160, measuredAt: new Date('2026-12-20T04:00:00+07:00') },
      change: { mb: 60, since: '2026-12-01' },
      error: 'lỗi',
    });
  });

  it('mới đo một lần thì chưa có mức tăng; link không phải cPanel thì null', () => {
    expect(summarizeStorage(url, [day('2026-12-01', 100)])?.change).toBeNull();
    expect(summarizeStorage('https://web.vn/wp-admin', [])).toBeNull();
  });
});
