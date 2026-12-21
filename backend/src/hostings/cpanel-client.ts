import { normalizeDomain } from '../common/domain.js';

const TIMEOUT_MS = 10_000;
const BYTES_PER_MB = 1024 * 1024;

/** Lỗi có thông báo viết sẵn cho người dùng, không kèm nội dung trả về hay thông tin đăng nhập. */
export class CpanelError extends Error {}

export interface CpanelLogin {
  /** VD "https://host.azdigihost.com:2083" */
  origin: string;
  username: string;
  password: string;
}

/** Quyền gọi API, dùng được cho nhiều lần gọi; nhớ closeSession khi xong. */
export interface CpanelSession {
  /** Đứng trước mọi đường dẫn; với phiên đăng nhập thì gồm cả mã "/cpsess1234567890". */
  baseUrl: string;
  username: string;
  headers: Record<string, string>;
  via: 'password' | 'token';
}

export interface CpanelQuota {
  usedMb: number;
  /** null = không giới hạn */
  limitMb: number | null;
  inodesUsed: number | null;
  inodesLimit: number | null;
}

/** Chỉ nhận cPanel qua HTTPS (cổng 2083): không bao giờ gửi mật khẩu qua kết nối không mã hoá. */
export function cpanelOrigin(loginUrl: string): string | null {
  try {
    const url = new URL(loginUrl);
    return url.protocol === 'https:' && url.port === '2083' ? url.origin : null;
  } catch {
    return null;
  }
}

/** API token không cần đăng nhập, và là cách duy nhất chạy tự động khi tài khoản bật xác thực 2 lớp. */
export function tokenSession(origin: string, username: string, apiToken: string): CpanelSession {
  return { baseUrl: origin, username, headers: { Authorization: `cpanel ${username}:${apiToken}` }, via: 'token' };
}

/**
 * Đăng nhập như form cPanel. Không dùng HTTP Basic: từ bản 136 cPanel mặc định không nhận Basic ở cổng
 * 2083, nên mật khẩu đúng vẫn bị từ chối.
 */
export async function openSession(login: CpanelLogin): Promise<CpanelSession> {
  const res = await send(`${login.origin}/login/?login_only=1`, {
    method: 'POST',
    body: new URLSearchParams({ user: login.username, pass: login.password }),
  });
  // Sai mật khẩu cũng trả JSON kèm mã 401, nên đọc nội dung trước khi xét mã lỗi.
  const body = asRecord(await res.json().catch(() => null));
  if (body.status !== 1) {
    if (body.message === 'invalid_login') throw new CpanelError('Hosting báo sai tài khoản hoặc mật khẩu');
    const reason = typeof body.message === 'string' && /^\w{1,40}$/.test(body.message) ? body.message : res.status;
    throw new CpanelError(`Hosting không cho đăng nhập tự động (${reason})`);
  }
  const token = /^\/cpsess\d+/.exec(String(body.security_token ?? body.redirect))?.[0];
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => c.startsWith('cpsession='))
    .at(-1);
  if (!token || !cookie) throw new CpanelError('Hosting không trả về phiên đăng nhập');
  return { baseUrl: login.origin + token, username: login.username, headers: { Cookie: cookie }, via: 'password' };
}

/** Đăng xuất để không để lại phiên đang mở; lỗi ở đây không ảnh hưởng số liệu đã đo. */
export async function closeSession(session: CpanelSession): Promise<void> {
  if (session.via === 'token') return;
  await send(`${session.baseUrl}/logout/`, { headers: session.headers }).catch(() => null);
}

/** Dung lượng cả tài khoản: UAPI Quota::get_quota_info. */
export async function fetchQuota(session: CpanelSession): Promise<CpanelQuota> {
  const data = asRecord(await uapi(session, 'Quota/get_quota_info'));
  const usedMb = toNumber(data.megabytes_used);
  const limitMb = toNumber(data.megabyte_limit);
  // Máy chủ tắt quota thì cPanel trả 0/0 - đó là "không biết", không phải "hosting trống".
  if (usedMb === null || (usedMb === 0 && !limitMb)) {
    throw new CpanelError('Hosting này không cung cấp số liệu dung lượng');
  }
  return {
    usedMb,
    limitMb: limitMb || null,
    inodesUsed: toNumber(data.inodes_used),
    inodesLimit: toNumber(data.inode_limit) || null,
  };
}

/**
 * Dung lượng thư mục riêng của từng tên miền trong tài khoản (MB). Tên miền không tách được thì không
 * có trong Map. DiskUsage thuộc API 2 (cPanel ghi là cũ, nhưng chưa có hàm UAPI thay thế) và chỉ trả
 * kích thước các thư mục nằm ngay dưới thư mục gốc của tài khoản.
 */
export async function fetchSiteSizes(session: CpanelSession): Promise<Map<string, number>> {
  const [domains, disk] = await Promise.all([
    uapi(session, 'DomainInfo/domains_data?format=hash'),
    api2(session, 'DiskUsage', 'fetchdiskusage'),
  ]);
  return siteSizes(domains, disk);
}

export function siteSizes(domainsData: unknown, diskRoot: unknown): Map<string, number> {
  const root = asRecord(diskRoot);
  const home = typeof root.name === 'string' ? root.name.replace(/\/+$/, '') : '';
  const folderMb = new Map<string, number>();
  for (const child of asArray(root.contents).map(asRecord)) {
    const bytes = toNumber(child.contained_usage);
    if (typeof child.name === 'string' && bytes !== null) folderMb.set(child.name, bytes / BYTES_PER_MB);
  }

  const data = asRecord(domainsData);
  // Thư mục cấp một chứa website: "/home/abc/public_html/public" → "public_html".
  const topFolder = (entry: Record<string, unknown>) => {
    const root = entry.documentroot;
    if (!home || typeof root !== 'string' || !root.startsWith(`${home}/`)) return null;
    return root.slice(home.length + 1).split('/')[0] || null;
  };

  const domainsByFolder = new Map<string, string[]>();
  for (const entry of [data.main_domain, ...asArray(data.addon_domains)].map(asRecord)) {
    const folder = topFolder(entry);
    if (!folder || typeof entry.domain !== 'string') continue;
    domainsByFolder.set(folder, [...(domainsByFolder.get(folder) ?? []), normalizeDomain(entry.domain)]);
  }

  const sizes = new Map<string, number>();
  for (const [folder, domains] of domainsByFolder) {
    const mb = folderMb.get(folder);
    // Hai website chung một thư mục cấp một: con số là tổng của cả hai, không gán cho web nào.
    if (mb !== undefined && domains.length === 1) sizes.set(domains[0], mb);
  }
  return sizes;
}

async function uapi(session: CpanelSession, path: string): Promise<unknown> {
  const body = asRecord(await request(session, `/execute/${path}`));
  // Gọi qua HTTP thì kết quả nằm ngay ở gốc; tài liệu lại mô tả có lớp "result" bao ngoài.
  const result = body.result === undefined ? body : asRecord(body.result);
  if (result.status !== 1) throw new CpanelError('Hosting từ chối yêu cầu xem dung lượng');
  return result.data;
}

async function api2(session: CpanelSession, module: string, func: string): Promise<unknown> {
  const query = new URLSearchParams({
    cpanel_jsonapi_user: session.username,
    cpanel_jsonapi_apiversion: '2',
    cpanel_jsonapi_module: module,
    cpanel_jsonapi_func: func,
  });
  const body = asRecord(await request(session, `/json-api/cpanel?${query}`));
  const data = asRecord(body.cpanelresult).data;
  return Array.isArray(data) ? data[0] : data;
}

async function request(session: CpanelSession, path: string): Promise<unknown> {
  const res = await send(session.baseUrl + path, {
    headers: { ...session.headers, Accept: 'application/json' },
  });
  const badToken = 'Hosting không nhận API token: token sai, hết hạn hoặc đã bị xoá';
  if (session.via === 'token' && (res.status === 401 || res.status === 403)) throw new CpanelError(badToken);
  if (!res.ok) throw new CpanelError(`Máy chủ hosting trả về lỗi ${res.status}`);
  const text = await res.text().catch(() => '');
  try {
    return JSON.parse(text);
  } catch {
    // cPanel trả trang web với mã 200 khi còn thiếu một bước xác thực, thay vì báo lỗi.
    if (/<title>[^<]*Login Security/i.test(text)) {
      throw new CpanelError(
        session.via === 'token'
          ? 'Hosting vẫn đòi mã xác thực 2 lớp dù đã dùng API token'
          : 'Tài khoản bật xác thực 2 lớp: bấm Sửa để thêm API token cPanel',
      );
    }
    if (session.via === 'token' && /<title>[^<]*Login/i.test(text)) throw new CpanelError(badToken);
    throw new CpanelError('Không đọc được dữ liệu hosting trả về');
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      // Không đi theo chuyển hướng, để mật khẩu chỉ tới đúng máy chủ đã khai báo.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CpanelError('Không kết nối được tới máy chủ hosting');
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** cPanel lúc trả số, lúc trả chuỗi số. */
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
