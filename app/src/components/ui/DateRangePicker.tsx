import { useState } from "react";
import {
  customRangeError,
  MIN_DATE,
  rangePresetLabels,
  todayVn,
  type DateRange,
  type RangePreset,
} from "../../lib/dateRange";
import { formatDate } from "../../lib/format";

const presets = Object.keys(rangePresetLabels) as RangePreset[];
const dateInput =
  "rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink-soft outline-none transition-colors focus:border-ink";

export function DateRangePicker({
  preset,
  range,
  onChange,
}: {
  preset: RangePreset;
  /** Khoảng ngày đang áp dụng. */
  range: DateRange;
  onChange: (preset: RangePreset, custom: DateRange | null) => void;
}) {
  // Bản nháp của khoảng tùy chỉnh: chỉ tải dữ liệu khi bấm Áp dụng, không tải lại theo từng phím gõ.
  const [draft, setDraft] = useState<DateRange | null>(null);
  const error = draft && customRangeError(draft);
  const active = draft ? "custom" : preset;

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs font-medium uppercase tracking-wider text-muted">Khoảng thời gian</span>
        <span className="text-xs tabular-nums text-muted">
          {formatDate(range.start)} – {formatDate(range.end)}
        </span>
      </div>
      <div role="group" aria-label="Khoảng thời gian" className="flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={active === p}
            onClick={() => {
              if (p === "custom") {
                setDraft({ start: range.start, end: range.end });
              } else {
                setDraft(null);
                onChange(p, null);
              }
            }}
            className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
              active === p
                ? "border-ink bg-ink text-white"
                : "border-border text-ink-soft hover:bg-surface-alt"
            }`}
          >
            {rangePresetLabels[p]}
          </button>
        ))}
      </div>
      {draft && (
        <form
          className="flex flex-wrap items-end gap-3 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (error) return;
            onChange("custom", draft);
            setDraft(null);
          }}
          noValidate
        >
          <label className="flex flex-col gap-1 text-xs text-muted">
            Từ ngày
            <input
              type="date"
              className={dateInput}
              min={MIN_DATE}
              max={todayVn()}
              value={draft.start}
              onChange={(e) => setDraft({ ...draft, start: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Đến ngày
            <input
              type="date"
              className={dateInput}
              min={MIN_DATE}
              max={todayVn()}
              value={draft.end}
              onChange={(e) => setDraft({ ...draft, end: e.target.value })}
            />
          </label>
          <button
            type="submit"
            disabled={!!error}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            Áp dụng
          </button>
          <button
            type="button"
            onClick={() => setDraft(null)}
            className="rounded-lg px-3 py-2 text-sm text-ink-soft hover:bg-surface-alt"
          >
            Hủy
          </button>
          {error && <p className="w-full text-xs text-pale-red-ink">{error}</p>}
        </form>
      )}
    </div>
  );
}
