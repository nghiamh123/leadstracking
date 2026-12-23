/** Các mốc giống bộ lọc của Google Search Console, thêm "Hôm nay" và "30 ngày" vốn có của app. */
export type RangePreset = "today" | "7d" | "28d" | "30d" | "3m" | "6m" | "12m" | "16m" | "custom";

export interface DateRange {
  start: string;
  end: string;
}

export const rangePresetLabels: Record<RangePreset, string> = {
  today: "Hôm nay",
  "7d": "7 ngày",
  "28d": "28 ngày",
  "30d": "30 ngày",
  "3m": "3 tháng",
  "6m": "6 tháng",
  "12m": "12 tháng",
  "16m": "16 tháng",
  custom: "Tùy chỉnh",
};

/** Ngày sớm nhất được chọn khi tùy chỉnh: chặn năm gõ dở (vd 0002) làm backend liệt kê hàng trăm nghìn ngày. */
export const MIN_DATE = "2020-01-01";

const DAY_MS = 86_400_000;

// Mọi phép tính ngày làm trên chuỗi YYYY-MM-DD theo UTC nên không phụ thuộc múi giờ của máy.
function toISODate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  return toISODate(new Date(Date.parse(iso) + days * DAY_MS));
}

/** Lùi n tháng; ngày không tồn tại thì lấy ngày cuối tháng (31/05 lùi 3 tháng → 28/02 hoặc 29/02). */
function subMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
  return toISODate(new Date(Date.UTC(y, m - 1 - months, Math.min(d, lastDay))));
}

/** Hôm nay theo giờ Việt Nam (toISOString lấy giờ UTC nên trước 7h sáng sẽ ra ngày hôm qua). */
export function todayVn(now = new Date()) {
  return toISODate(new Date(now.getTime() + 7 * 3_600_000));
}

export function resolveRange(
  preset: RangePreset,
  custom: DateRange | null,
  today = todayVn(),
): DateRange & { days: number } {
  let start: string;
  let end = today;
  if (preset === "custom" && custom) ({ start, end } = custom);
  else if (preset === "today") start = today;
  else if (preset.endsWith("m")) start = addDays(subMonths(today, parseInt(preset)), 1);
  else start = addDays(today, 1 - (parseInt(preset) || 30));
  return { start, end, days: Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1 };
}

/** Lỗi của khoảng tùy chỉnh để hiện cho người dùng; null = hợp lệ. */
export function customRangeError({ start, end }: DateRange, today = todayVn()): string | null {
  if (!start || !end) return "Chọn đủ ngày bắt đầu và ngày kết thúc.";
  if (start > end) return "Ngày bắt đầu phải trước ngày kết thúc.";
  if (start < MIN_DATE) return "Ngày bắt đầu phải từ 01/01/2020.";
  if (end > today) return "Ngày kết thúc không được sau hôm nay.";
  return null;
}

/** Kỳ liền trước, cùng số ngày. */
export function previousRange(start: string, days: number): DateRange {
  return { start: addDays(start, -days), end: addDays(start, -1) };
}
