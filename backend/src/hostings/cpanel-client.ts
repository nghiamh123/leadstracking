import { normalizeDomain } from '../common/domain.js';

const TIMEOUT_MS = 15_000;
const BYTES_PER_MB = 1024 * 1024;

/** Lỗi có thông báo viết sẵn cho người dùng, không kèm nội dung trả về hay thông tin đăng nhập. */
export class CpanelError extends Error {}

export interface CpanelLogin {
  /** VD "https://host.azdigihost.com:2083" */
  origin: string;
  username: string;
  password: string;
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

/** Dung lượng cả tài khoản: UAPI Quota::get_quota_info. */
export async function fetchQuota(login: CpanelLogin): Promise<CpanelQuota> {
  const data = asRecord(await uapi(login, 'Quota/get_quota_info'));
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
export async function fetchSiteSizes(login: CpanelLogin): Promise<Map<string, number>> {
  const [domains, disk] = await Promise.all([
    uapi(login, 'DomainInfo/domains_data?format=hash'),
    api2(login, 'DiskUsage', 'fetchdiskusage'),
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

async function uapi(login: CpanelLogin, path: string): Promise<unknown> {
  const body = asRecord(await request(login, `/execute/${path}`));
  // Gọi qua HTTP thì kết quả nằm ngay ở gốc; tài liệu lại mô tả có lớp "result" bao ngoài.
  const result = body.result === undefined ? body : asRecord(body.result);
  if (result.status !== 1) throw new CpanelError('Hosting từ chối yêu cầu xem dung lượng');
  return result.data;
}

async function api2(login: CpanelLogin, module: string, func: string): Promise<unknown> {
  const query = new URLSearchParams({
    cpanel_jsonapi_user: login.username,
    cpanel_jsonapi_apiversion: '2',
    cpanel_jsonapi_module: module,
    cpanel_jsonapi_func: func,
  });
  const body = asRecord(await request(login, `/json-api/cpanel?${query}`));
  const data = asRecord(body.cpanelresult).data;
  return Array.isArray(data) ? data[0] : data;
}

async function request(login: CpanelLogin, path: string): Promise<unknown> {
  const credentials = Buffer.from(`${login.username}:${login.password}`).toString('base64');
  let res: Response;
  try {
    res = await fetch(login.origin + path, {
      headers: { Authorization: `Basic ${credentials}`, Accept: 'application/json' },
      // Không đi theo chuyển hướng, để mật khẩu chỉ tới đúng máy chủ đã khai báo.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CpanelError('Không kết nối được tới máy chủ hosting');
  }
  if (res.status === 401 || res.status === 403) {
    throw new CpanelError('Hosting từ chối đăng nhập: kiểm tra lại tài khoản và mật khẩu');
  }
  if (!res.ok) throw new CpanelError(`Máy chủ hosting trả về lỗi ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new CpanelError('Không đọc được dữ liệu hosting trả về');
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
