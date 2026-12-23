import type {
  AppUser,
  Keyword,
  Lead,
  LeadChannel,
  LeadStatus,
  Order,
  OrderStatus,
  AuditLogEntry,
  Role,
  SyncLogEntry,
  Website,
  HostingAccount,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from "./types";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:3000/api";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  let message = res.statusText;
  try {
    const body = await res.json();
    message = Array.isArray(body.message) ? body.message.join(", ") : (body.message ?? message);
  } catch {
    // response body wasn't JSON - keep statusText
  }
  return new ApiError(message, res.status);
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      // Bỏ qua trang cảnh báo của ngrok free tier khi API chạy qua tunnel -
      // không ảnh hưởng gì khi gọi thẳng localhost (backend chỉ đọc nếu có).
      "ngrok-skip-browser-warning": "true",
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });

  if (!res.ok) throw await toApiError(res);

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return text ? JSON.parse(text) : (undefined as T);
}

function qs(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== "");
  if (entries.length === 0) return "";
  return "?" + new URLSearchParams(entries as [string, string][]).toString();
}

// ---- Auth ----
export interface MeResponse {
  id: string;
  name: string;
  email: string;
  role: Role;
  team: string | null;
  status: string;
  /** null = chưa xác minh email → chưa nhận email thông báo. */
  emailVerifiedAt: string | null;
  notifyTickets: boolean;
  notifyReminders: boolean;
  notifyDailyDigest: boolean;
  /** true = đang dùng mật khẩu admin cấp → bị chuyển tới trang Tài khoản để tự đổi trước. */
  mustChangePassword: boolean;
  /** Tài khoản chủ hệ thống - người duy nhất thấy nút Xoá tài khoản. */
  isSuperAdmin?: boolean;
}

export type NotificationSettings = Pick<MeResponse, "notifyTickets" | "notifyReminders" | "notifyDailyDigest">;

export const authApi = {
  login: (email: string, password: string) =>
    apiFetch<MeResponse>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  me: () => apiFetch<MeResponse>("/auth/me"),
  logout: () => apiFetch<{ ok: true }>("/auth/logout", { method: "POST" }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ ok: true }>("/auth/password", {
      method: "PATCH",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  updateNotificationSettings: (data: Partial<NotificationSettings>) =>
    apiFetch<MeResponse>("/auth/notification-settings", { method: "PATCH", body: JSON.stringify(data) }),
  sendVerification: () =>
    apiFetch<{ ok: true; alreadyVerified?: true }>("/auth/verify-email/send", { method: "POST" }),
  confirmEmail: (token: string) =>
    apiFetch<{ ok: true; email: string }>("/auth/verify-email/confirm", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  forgotPassword: (email: string) =>
    apiFetch<{ ok: true }>("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (token: string, newPassword: string) =>
    apiFetch<{ ok: true }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),
};

// ---- Websites ----
export const websitesApi = {
  list: () => apiFetch<Website[]>("/websites"),
  create: (data: {
    name: string;
    domain: string;
    gscProperty: string;
    trafficCsvUrl?: string;
    keywordsCsvUrl?: string;
  }) => apiFetch<Website>("/websites", { method: "POST", body: JSON.stringify(data) }),
  update: (
    id: string,
    data: Partial<{
      name: string;
      domain: string;
      gscProperty: string;
      trafficCsvUrl: string;
      keywordsCsvUrl: string;
    }>,
  ) => apiFetch<Website>(`/websites/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  reconnect: (id: string) => apiFetch<Website>(`/websites/${id}/reconnect`, { method: "POST" }),
  uploadGscData: (
    id: string,
    files: { traffic?: File; keywords?: File },
    range?: { start?: string; end?: string },
  ) => {
    const form = new FormData();
    if (files.traffic) form.append("traffic", files.traffic);
    if (files.keywords) form.append("keywords", files.keywords);
    return apiFetch<{
      traffic?: { ok: boolean; rows: number };
      keywords?: { ok: boolean; rows: number };
    }>(`/websites/${id}/gsc-upload${qs({ rangeStart: range?.start, rangeEnd: range?.end })}`, {
      method: "POST",
      body: form,
    });
  },
};

// ---- Hosting ----
export interface HostingInput {
  websiteId: string;
  label?: string;
  loginUrl: string;
  username?: string;
  /** Khi sửa: không gửi = giữ nguyên, chuỗi rỗng = xoá mật khẩu đã lưu. */
  password?: string;
  /** API token cPanel, quy ước giống password. */
  apiToken?: string;
  note?: string;
}

export const hostingsApi = {
  list: () => apiFetch<HostingAccount[]>("/hostings"),
  create: (data: HostingInput) =>
    apiFetch<HostingAccount>("/hostings", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: Partial<HostingInput>) =>
    apiFetch<HostingAccount>(`/hostings/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/hostings/${id}`, { method: "DELETE" }),
  /** Đo lại dung lượng ngay, trả về danh sách đã cập nhật. */
  syncStorage: () => apiFetch<HostingAccount[]>("/hostings/storage/sync", { method: "POST" }),
  revealPassword: (id: string) => apiFetch<{ password: string }>(`/hostings/${id}/password`),
};

// ---- Users ----
export const usersApi = {
  list: () => apiFetch<AppUser[]>("/users"),
  invite: (data: { name: string; email: string; role: Role; team?: string; password: string }) =>
    apiFetch<AppUser>("/users/invite", { method: "POST", body: JSON.stringify(data) }),
  updateRole: (id: string, role: Role) =>
    apiFetch<AppUser>(`/users/${id}/role`, { method: "PATCH", body: JSON.stringify({ role }) }),
  updateStatus: (id: string, status: AppUser["status"]) =>
    apiFetch<AppUser>(`/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  resetPassword: (id: string, newPassword: string) =>
    apiFetch<{ ok: true }>(`/users/${id}/password`, {
      method: "PATCH",
      body: JSON.stringify({ newPassword }),
    }),
  sendVerification: (id: string) =>
    apiFetch<{ ok: true; alreadyVerified?: true }>(`/users/${id}/send-verification`, { method: "POST" }),
  deletePreview: (id: string) => apiFetch<UserOwnedDataCounts>(`/users/${id}/delete-preview`),
  remove: (id: string, transferToId?: string) =>
    apiFetch<{ ok: true }>(
      `/users/${id}${transferToId ? `?transferToId=${encodeURIComponent(transferToId)}` : ""}`,
      { method: "DELETE" },
    ),
};

/** Dữ liệu của một tài khoản sẽ được chuyển cho người nhận khi xoá tài khoản đó. */
export interface UserOwnedDataCounts {
  leads: number;
  orders: number;
  tickets: number;
  ticketComments: number;
  ticketImages: number;
  leadActivities: number;
  reminders: number;
  auditLogs: number;
}

// ---- Dashboard ----
export interface DashboardSummary {
  clicks: number;
  leadCount: number;
  orderCount: number;
}
export interface TrendPoint {
  date: string;
  /** null = ngoài khoảng có số liệu GSC (trước ngày đầu tiên, hoặc sau ngày cuối vì GSC trả trễ). */
  clicks: number | null;
  leads: number;
  orders: number;
}
export interface WebsiteFunnelRow {
  websiteId: string;
  websiteName: string;
  clicks: number;
  /** null = website chưa đo được tín hiệu (chưa gắn mã, GA4 cũng không có). */
  signalCount: number | null;
  leadCount: number;
  orderCount: number;
  leadRate: number;
  orderRate: number;
  totalRate: number;
}

export interface WebsiteTrendPoint {
  date: string;
  [websiteId: string]: string | number | null;
}
export interface WebsiteTrendResponse {
  websites: { id: string; name: string; domain: string }[];
  data: WebsiteTrendPoint[];
}

export type SignalType = "call" | "zalo" | "messenger" | "form";
export type SignalSource = "organic" | "ads" | "social" | "referral" | "direct";

/** Tín hiệu liên hệ tự động đếm trên website (script lt.js) hoặc lấy từ GA4. */
export interface SignalReport {
  total: number;
  connectedSites: number;
  /** Trong đó, số website có số liệu lấy từ GA4 trong khoảng đang xem. */
  ga4Sites: number;
  since: string | null;
  byType: { type: SignalType; count: number }[];
  bySource: { source: SignalSource; count: number }[];
  topPages: { websiteId: string; landingPath: string; count: number }[];
}

export interface DashboardOverview {
  summary: DashboardSummary;
  previous: DashboardSummary;
  /** Ngày đầu tiên có số liệu traffic (YYYY-MM-DD); null = chưa có số liệu nào. */
  trafficSince: string | null;
  /** Chỉ có khi lọc theo 1 website. */
  trend: TrendPoint[] | null;
  /** Chỉ có khi xem tất cả website. */
  trendByWebsite: WebsiteTrendResponse | null;
  byWebsite: WebsiteFunnelRow[];
  signals: SignalReport;
}

export const dashboardApi = {
  overview: (params: {
    start: string;
    end: string;
    prevStart: string;
    prevEnd: string;
    websiteId?: string;
    salesRepId?: string;
  }) => apiFetch<DashboardOverview>(`/dashboard/overview${qs(params)}`),
  summary: (params: { start: string; end: string; websiteId?: string; salesRepId?: string }) =>
    apiFetch<DashboardSummary>(`/dashboard/summary${qs(params)}`),
  trend: (params: { start: string; end: string; websiteId?: string; salesRepId?: string }) =>
    apiFetch<TrendPoint[]>(`/dashboard/trend${qs(params)}`),
  trendByWebsite: (params: { start: string; end: string }) =>
    apiFetch<WebsiteTrendResponse>(`/dashboard/trend-by-website${qs(params)}`),
  byWebsite: (params: { start: string; end: string; salesRepId?: string }) =>
    apiFetch<WebsiteFunnelRow[]>(`/dashboard/by-website${qs(params)}`),
  exportUrl: (params: { start: string; end: string; salesRepId?: string }) =>
    `${API_BASE}/dashboard/export.csv${qs(params)}`,
};

// ---- Keywords ----
export interface KeywordsPage {
  data: Keyword[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const keywordsApi = {
  list: (params: {
    websiteId?: string;
    search?: string;
    sortBy?: string;
    sortDir?: string;
    page?: number;
    pageSize?: number;
  }) =>
    apiFetch<KeywordsPage>(
      `/keywords${qs({
        websiteId: params.websiteId,
        search: params.search,
        sortBy: params.sortBy,
        sortDir: params.sortDir,
        page: params.page?.toString(),
        pageSize: params.pageSize?.toString(),
      })}`,
    ),
};

// ---- Leads ----
export interface LeadsPage {
  data: Lead[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface LeadOption {
  id: string;
  customerName: string;
  date: string;
  status: LeadStatus;
}

export const leadsApi = {
  /** Không phân trang - dùng cho dropdown/tra cứu (vd liên kết Lead ở trang Đơn hàng). */
  list: (params: { websiteId?: string; status?: LeadStatus; salesRepId?: string; search?: string }) =>
    apiFetch<Lead[]>(`/leads${qs(params)}`),
  /** Danh sách gọn cho ô chọn "Liên kết với Lead" (lead đang chăm sóc/đã chuyển đơn). */
  options: () => apiFetch<LeadOption[]>("/leads/options"),
  listPaged: (params: {
    websiteId?: string;
    status?: LeadStatus;
    salesRepId?: string;
    search?: string;
    page: number;
    pageSize: number;
  }) =>
    apiFetch<LeadsPage>(
      `/leads${qs({ ...params, page: String(params.page), pageSize: String(params.pageSize) })}`,
    ),
  create: (data: Omit<Lead, "id">) =>
    apiFetch<Lead>("/leads", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Omit<Lead, "id">>) =>
    apiFetch<Lead>(`/leads/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/leads/${id}`, { method: "DELETE" }),
  history: (id: string) => apiFetch<AuditLogEntry[]>(`/leads/${id}/history`),
  templateUrl: () => `${API_BASE}/leads/template.csv`,
  import: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<{ success: number; failed: number; errors: string[] }>("/leads/import", {
      method: "POST",
      body: form,
    });
  },
  importSignal: async (file: File, year: number) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<SignalImportResult>(`/leads/import-signal${qs({ year: String(year) })}`, {
      method: "POST",
      body: form,
    });
  },
  importSignalUrl: (url: string, year: number) =>
    apiFetch<SignalImportResult>("/leads/import-signal-url", {
      method: "POST",
      body: JSON.stringify({ url, year }),
    }),
};

export interface SignalImportResult {
  success: number;
  ordersCreated: number;
  failed: number;
  errors: string[];
  newSalesAccounts: { name: string; email: string; tempPassword: string }[];
}

// ---- Orders ----
export interface OrdersPage {
  data: Order[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Tổng giá trị của toàn bộ tập đã lọc (không tính đơn đã huỷ), không chỉ trang hiện tại. */
  totalValue: number;
}

export const ordersApi = {
  list: (params: { websiteId?: string; status?: OrderStatus; salesRepId?: string }) =>
    apiFetch<Order[]>(`/orders${qs(params)}`),
  listPaged: (params: {
    websiteId?: string;
    status?: OrderStatus;
    salesRepId?: string;
    page: number;
    pageSize: number;
  }) =>
    apiFetch<OrdersPage>(
      `/orders${qs({ ...params, page: String(params.page), pageSize: String(params.pageSize) })}`,
    ),
  create: (data: Omit<Order, "id">) =>
    apiFetch<Order>("/orders", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Omit<Order, "id">>) =>
    apiFetch<Order>(`/orders/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/orders/${id}`, { method: "DELETE" }),
  templateUrl: () => `${API_BASE}/orders/template.csv`,
  import: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<{ success: number; failed: number; errors: string[] }>("/orders/import", {
      method: "POST",
      body: form,
    });
  },
};

// ---- Sync logs ----
export interface SyncLogsPage {
  data: SyncLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const syncLogsApi = {
  list: (params: { websiteId?: string; status?: string; page: number; pageSize: number }) =>
    apiFetch<SyncLogsPage>(
      `/sync-logs${qs({ ...params, page: String(params.page), pageSize: String(params.pageSize) })}`,
    ),
  rerun: (id: string) => apiFetch<unknown>(`/sync-logs/${id}/rerun`, { method: "POST" }),
  syncNow: (websiteId: string) =>
    apiFetch<unknown>("/sync-logs/sync", { method: "POST", body: JSON.stringify({ websiteId }) }),
};

// ---- Lịch sử đăng nhập admin các website ----
export interface LoginEventEntry {
  id: string;
  websiteId: string;
  username: string;
  success: boolean;
  ip: string | null;
  userAgent: string | null;
  occurredAt: string;
  user: { name: string } | null;
  // Vị trí suy ra từ IP; geoCheckedAt null = chưa tra xong, countryCode null mà đã tra = IP nội bộ.
  countryCode: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  isp: string | null;
  asn: string | null;
  latitude: number | null;
  longitude: number | null;
  geoCheckedAt: string | null;
}

export interface LoginEventsPage {
  data: LoginEventEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface LoginEventsSummary {
  successToday: number;
  failedToday: number;
  activeUsersToday: number;
  suspicious: { websiteId: string; username: string; failedCount: number }[];
}

export interface LoginTrackingStatus {
  websiteId: string;
  lastEventAt: string | null;
  eventCount: number;
}

export const loginEventsApi = {
  statusByWebsite: () => apiFetch<LoginTrackingStatus[]>("/login-events/status-by-website"),
  list: (params: {
    websiteId?: string;
    username?: string;
    success?: string;
    area?: string;
    from?: string;
    to?: string;
    page: number;
    pageSize: number;
  }) =>
    apiFetch<LoginEventsPage>(
      `/login-events${qs({ ...params, page: String(params.page), pageSize: String(params.pageSize) })}`,
    ),
  summary: () => apiFetch<LoginEventsSummary>("/login-events/summary"),
};

// ---- Tín hiệu từ website (script lt.js) ----
export interface SignalStatus extends LoginTrackingStatus {
  /** Ngày gần nhất có tín hiệu lấy từ GA4; null = chưa có số GA4. */
  ga4LastDate: string | null;
}

export const signalsApi = {
  statusByWebsite: () => apiFetch<SignalStatus[]>("/signals/status-by-website"),
};

/** Thẻ script để dán vào website. data-endpoint chỉ cần khi API khác tên miền với app (VD lúc dev). */
export function signalSnippet(websiteId: string): string {
  const { origin } = window.location;
  const endpoint = new URL(`${API_BASE}/signals`, origin).href;
  const custom = endpoint === `${origin}/api/signals` ? "" : ` data-endpoint="${endpoint}"`;
  return `<script async src="${origin}/lt.js" data-site="${websiteId}"${custom}></script>`;
}

// ---- Mức sử dụng app ----
export interface UsageSummaryRow {
  userId: string;
  activeDays: number;
  dashboardViews: number;
  lastAt: string;
}

export const usageApi = {
  track: (path: string) => apiFetch<void>("/usage", { method: "POST", body: JSON.stringify({ path }) }),
  summary: () => apiFetch<UsageSummaryRow[]>("/usage/summary"),
};

// ---- Chăm sóc khách (lần liên hệ + lịch nhắc) ----
export type LeadActivityType = "call" | "message" | "meeting" | "email" | "other";

export interface LeadActivity {
  id: string;
  leadId: string;
  type: LeadActivityType;
  note: string | null;
  happenedAt: string;
  user: { name: string };
}

export interface Reminder {
  id: string;
  leadId: string;
  userId: string;
  dueAt: string;
  note: string;
  doneAt: string | null;
  source: "manual" | "assistant";
  lead?: { id: string; customerName: string; status: LeadStatus };
  user?: { id: string; name: string };
}

export const followupsApi = {
  care: (leadId: string) =>
    apiFetch<{ activities: LeadActivity[]; reminders: Reminder[] }>(`/leads/${leadId}/care`),
  logActivity: (leadId: string, data: { type: LeadActivityType; note?: string }) =>
    apiFetch<LeadActivity>(`/leads/${leadId}/activities`, { method: "POST", body: JSON.stringify(data) }),
  createReminder: (leadId: string, data: { dueAt: string; note: string }) =>
    apiFetch<Reminder>(`/leads/${leadId}/reminders`, { method: "POST", body: JSON.stringify(data) }),
  /** Lịch nhắc chưa xong của chính người dùng (gồm cả quá hạn), sắp theo hạn. */
  myReminders: () => apiFetch<Reminder[]>("/reminders"),
  setDone: (id: string, done: boolean) =>
    apiFetch<Reminder>(`/reminders/${id}`, { method: "PATCH", body: JSON.stringify({ done }) }),
  removeReminder: (id: string) => apiFetch<{ ok: true }>(`/reminders/${id}`, { method: "DELETE" }),
};

// ---- Ticket báo lỗi cho dev ----
export interface TicketUser {
  id: string;
  name: string;
  role: Role;
}

export interface TicketImage {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface Ticket {
  id: string;
  number: number;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  department: Role;
  websiteId: string | null;
  pageUrl: string | null;
  resolvedAt: string | null;
  /** Có giá trị khi ảnh đính kèm đã bị cron xoá (3 ngày sau khi ticket hoàn thành). */
  imagesPurgedAt: string | null;
  createdAt: string;
  updatedAt: string;
  website: { id: string; name: string; domain: string } | null;
  createdBy: TicketUser;
  assignee: TicketUser | null;
  _count: { comments: number; images: number };
}

export interface TicketComment {
  id: string;
  body: string;
  createdAt: string;
  user: TicketUser;
}

export interface TicketDetail extends Ticket {
  comments: TicketComment[];
  images: TicketImage[];
}

export interface TicketsPage {
  data: Ticket[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Số ticket theo trạng thái, trên tập đã lọc nhưng không tính bộ lọc trạng thái. */
  statusCounts: Record<TicketStatus, number>;
}

export interface TicketInput {
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  websiteId?: string;
  pageUrl: string;
}

export const ticketsApi = {
  list: (params: {
    status?: TicketStatus;
    priority?: TicketPriority;
    category?: TicketCategory;
    department?: Role;
    search?: string;
    page: number;
    pageSize: number;
  }) =>
    apiFetch<TicketsPage>(
      `/tickets${qs({ ...params, page: String(params.page), pageSize: String(params.pageSize) })}`,
    ),
  get: (id: string) => apiFetch<TicketDetail>(`/tickets/${id}`),
  create: (data: TicketInput) =>
    apiFetch<Ticket>("/tickets", { method: "POST", body: JSON.stringify(data) }),
  /** assigneeId: chuỗi rỗng = bỏ gán (chỉ admin). */
  update: (
    id: string,
    data: Partial<TicketInput> & { status?: TicketStatus; assigneeId?: string },
  ) => apiFetch<Ticket>(`/tickets/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  comment: (id: string, body: string) =>
    apiFetch<TicketComment>(`/tickets/${id}/comments`, { method: "POST", body: JSON.stringify({ body }) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/tickets/${id}`, { method: "DELETE" }),
  /** Mỗi request 1 ảnh (đã nén) để không vượt giới hạn body 1MB của nginx. */
  uploadImage: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<TicketImage>(`/tickets/${id}/images`, { method: "POST", body: form });
  },
  removeImage: (id: string, imageId: string) =>
    apiFetch<{ ok: true }>(`/tickets/${id}/images/${imageId}`, { method: "DELETE" }),
  /** Ảnh cần cookie đăng nhập nên tải bằng fetch rồi dựng blob URL, không dùng thẳng <img src>. */
  imageBlob: async (id: string, imageId: string): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/tickets/${id}/images/${imageId}`, {
      credentials: "include",
      headers: { "ngrok-skip-browser-warning": "true" },
    });
    if (!res.ok) throw await toApiError(res);
    return res.blob();
  },
};

// ---- Trợ lý AI ----
export type AssistantPersonaKey = "ops" | "seo" | "sales";

export interface AssistantPersona {
  key: AssistantPersonaKey;
  label: string;
  description: string;
}

export interface AssistantStatus {
  /** Trợ lý mà role hiện tại được dùng; phần tử đầu là mặc định. */
  personas: AssistantPersona[];
  dailyLimit: number;
  usedToday: number;
  retentionDays: number;
}

export interface AssistantConversation {
  id: string;
  title: string | null;
  persona: AssistantPersonaKey;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
  toolsUsed: string[];
  createdAt: string;
}

export interface AssistantReply {
  text: string;
  toolsUsed: string[];
  truncated: boolean;
}

export const assistantApi = {
  status: () => apiFetch<AssistantStatus>("/assistant/status"),
  conversations: () => apiFetch<AssistantConversation[]>("/assistant/conversations"),
  createConversation: (persona: AssistantPersonaKey) =>
    apiFetch<AssistantConversation>("/assistant/conversations", {
      method: "POST",
      body: JSON.stringify({ persona }),
    }),
  messages: (id: string) => apiFetch<AssistantMessage[]>(`/assistant/conversations/${id}/messages`),
  remove: (id: string) =>
    apiFetch<{ ok: true }>(`/assistant/conversations/${id}`, { method: "DELETE" }),

  /**
   * Gửi tin và đọc câu trả lời dạng Server-Sent Events. Dùng fetch + ReadableStream thay vì
   * EventSource vì EventSource không gửi được POST body.
   */
  send: async (
    id: string,
    text: string,
    handlers: { onText: (delta: string) => void; onTool: (label: string) => void },
  ): Promise<AssistantReply> => {
    const res = await fetch(`${API_BASE}/assistant/conversations/${id}/messages`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) throw await toApiError(res);
    if (!res.body) throw new ApiError("Trình duyệt không hỗ trợ stream", 500);

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const event = /^event: (.*)$/m.exec(raw)?.[1];
        const data = /^data: (.*)$/m.exec(raw)?.[1];
        if (!event || data === undefined) continue; // comment ": ping" giữ kết nối
        const payload = JSON.parse(data);
        if (event === "text") handlers.onText(payload.delta);
        else if (event === "tool") handlers.onTool(payload.label);
        else if (event === "done") return payload as AssistantReply;
        else if (event === "error") throw new ApiError(payload.message, 500);
      }
    }
    throw new ApiError("Mất kết nối trước khi trợ lý trả lời xong", 500);
  },
};

export type { LeadChannel };
