import { RotateCcw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MultiField } from "@/components/FilterBar";
import { PTYPE_OPTIONS, shortPeriod } from "@/lib/convictionNewDashboard";
import { displayRange, sortRangeNames, sortUnitNames } from "@/lib/rangeUnitFilters";

function SegBtn({ active, onClick, children, testId }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "rounded-sm px-3 py-1.5 text-xs font-semibold border transition-colors",
        active
          ? "bg-brand-navy text-white border-brand-navy"
          : "bg-white text-slate-600 border-slate-200 hover:border-teal-600 hover:text-teal-800",
      )}
    >
      {children}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500 mb-1.5">{label}</div>
      {children}
    </div>
  );
}

function NativeSelect({ value, onChange, options, testId, disabled }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        data-testid={testId}
        className={cn(
          "h-9 rounded-sm bg-white text-sm border-slate-200 focus:ring-2 focus:ring-teal-600/35",
          disabled && "opacity-60 cursor-not-allowed bg-slate-50",
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 rounded-sm">
        {options.map((o) => {
          const v = typeof o === "object" ? o.value : o;
          const lab = typeof o === "object" ? o.label : o;
          return (
            <SelectItem key={v} value={v}>
              {lab}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export default function NewDashboardFilters({
  meta,
  f,
  set,
  presets,
  onPreset,
  onReset,
  compareMode,
  yoyMissing,
  weightNote,
}) {
  const periods = f.periods || [];
  const baseDisabled = !compareMode;
  const unitRanges = meta?.unit_ranges || {};
  const selectedUnits = f.units || [];
  const allRanges = sortRangeNames([...new Set((meta?.ranges || []).map((r) => displayRange(r)).filter(Boolean))]);
  const rangeOptions = selectedUnits.length
    ? sortRangeNames([...new Set(selectedUnits.map((u) => displayRange(unitRanges[u])).filter(Boolean))])
    : allRanges;

  return (
    <div className="surface-panel rounded-sm p-4 space-y-3" data-testid="conviction-new-dashboard-filters">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-teal-700">Filters</div>
          <p className="text-xs text-slate-600 mt-0.5">
            Live conviction data · policy scoring {weightNote}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 rounded-sm gap-1.5"
          onClick={onReset}
          data-testid="conviction-new-dashboard-reset"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </Button>
      </div>

      {presets?.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="conviction-new-dashboard-presets">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onPreset(p)}
              className="rounded-sm border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-600 hover:text-teal-800 hover:bg-teal-50"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">View</span>
        <SegBtn active={compareMode} testId="cnd-view-compare" onClick={() => set({ viewMode: "compare" })}>
          Performance + Improvement
        </SegBtn>
        <SegBtn active={!compareMode} testId="cnd-view-single" onClick={() => set({ viewMode: "single" })}>
          Selected period only
        </SegBtn>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Field label="Court Type">
          <NativeSelect testId="cnd-type" value={f.type} onChange={(v) => set({ type: v })} options={meta?.types || []} />
        </Field>
        <MultiField
          label="Range"
          values={f.ranges}
          onChange={(v) => set({ ranges: v })}
          options={rangeOptions}
          allLabel="All ranges"
          testId="cnd-range"
        />
        <MultiField
          label="Unit"
          values={f.units}
          onChange={(v) => {
            const parents = [...new Set(v.map((u) => displayRange(unitRanges[u])).filter(Boolean))];
            const ranges = (f.ranges || []).length && v.length && parents.length ? parents : (f.ranges || []);
            set({ units: v, ranges });
          }}
          options={sortUnitNames(meta?.units || [])}
          allLabel="All units"
          testId="cnd-unit"
        />
        <MultiField
          label="Rank category"
          values={f.categories}
          onChange={(v) => set({ categories: v })}
          options={meta?.categories || []}
          allLabel="All categories"
          testId="cnd-category"
        />
        <Field label="Latest period type">
          <NativeSelect testId="cnd-ptype" value={f.ptype} onChange={(v) => set({ ptype: v })} options={PTYPE_OPTIONS} />
        </Field>
        <Field label="Latest period">
          <NativeSelect
            testId="cnd-latest"
            value={f.latest}
            onChange={(v) => set({ latest: v })}
            options={periods.map((p) => ({ value: p, label: shortPeriod(p) }))}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Field label="Base mode">
          <NativeSelect
            testId="cnd-base-mode"
            value={f.baseMode}
            onChange={(v) => set({ baseMode: v })}
            disabled={baseDisabled}
            options={[
              { value: "yoy", label: "Same period last year" },
              { value: "prev", label: "Immediately preceding" },
              { value: "custom", label: "Custom base period" },
            ]}
          />
        </Field>
        <Field label="Base period">
          <NativeSelect
            testId="cnd-base"
            value={f.base || periods[0] || ""}
            onChange={(v) => set({ baseMode: "custom", customBase: v })}
            disabled={baseDisabled || f.baseMode !== "custom"}
            options={periods.map((p) => ({ value: p, label: shortPeriod(p) }))}
          />
        </Field>
        <Field label="Rank among">
          <NativeSelect
            testId="cnd-rank-among"
            value={f.rankAmong}
            onChange={(v) => set({ rankAmong: v })}
            options={[
              { value: "all", label: "All units (statewide)" },
              { value: "selection", label: "Current selection only" },
            ]}
          />
        </Field>
        <div className="col-span-2 md:col-span-3 xl:col-span-3 flex items-end">
          <div className="text-xs text-slate-600 leading-snug rounded-sm border border-slate-200 bg-slate-50 px-3 py-2 w-full">
            Score weights are fixed by policy ({weightNote}). This dashboard does not override them.
          </div>
        </div>
      </div>

      {yoyMissing && compareMode && (
        <div className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="cnd-yoy-missing">
          Year-ago period is not available for {shortPeriod(f.latest)}. Showing selected period only until a base exists.
        </div>
      )}

      {(f.units?.length > 0 || f.ranges?.length > 0 || f.categories?.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {f.ranges?.map((r) => (
            <span key={`r-${r}`} className="rounded-sm bg-teal-50 border border-teal-200 text-teal-900 px-2 py-0.5 text-[11px]">
              Range: {r}
            </span>
          ))}
          {f.units?.map((u) => (
            <span key={`u-${u}`} className="rounded-sm bg-sky-50 border border-sky-200 text-sky-900 px-2 py-0.5 text-[11px]">
              {u}
            </span>
          ))}
          {f.categories?.map((c) => (
            <span key={`c-${c}`} className="rounded-sm bg-slate-100 border border-slate-200 text-slate-700 px-2 py-0.5 text-[11px]">
              {c}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
