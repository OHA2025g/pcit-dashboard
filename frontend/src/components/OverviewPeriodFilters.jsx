import { ArrowRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { clampLatestToBase, periodsAtOrBefore } from "@/lib/periodFilters";

const Field = ({ label, value, onChange, options, testId, disabledOptions = [] }) => (
  <div className="min-w-0">
    <div className="text-[9px] uppercase tracking-[0.12em] font-semibold text-slate-500 mb-0.5 leading-none">{label}</div>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className="h-7 rounded-sm bg-white text-xs border-slate-200 focus:ring-2 focus:ring-teal-600/35"
        data-testid={testId}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 rounded-sm">
        {(options || []).map((o) => {
          const optValue = typeof o === "object" ? o.value : o;
          const optLabel = typeof o === "object" ? (o.label ?? o.value) : o;
          const disabled = disabledOptions.includes(optValue);
          return (
            <SelectItem
              key={optValue}
              value={optValue}
              disabled={disabled}
              className={disabled ? "text-slate-400 opacity-50" : undefined}
            >
              {optLabel}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  </div>
);

export default function OverviewPeriodFilters({
  comparison,
  onComparisonChange,
  periodType,
  onPeriodTypeChange,
  periodTypeOptions = [],
  periods = [],
  base,
  latest,
  onBaseChange,
  onLatestChange,
  onPeriodChange,
}) {
  const latestDisabled = comparison === "base_vs_latest"
    ? periodsAtOrBefore(periods, base)
    : [];

  return (
    <div
      className="surface-panel rounded-sm px-3 py-1.5 flex flex-col lg:flex-row lg:flex-wrap lg:items-end gap-2 lg:gap-3"
      data-testid="overview-period-filters"
    >
      <div className="min-w-0">
        <div className="text-[9px] uppercase tracking-[0.12em] font-semibold text-slate-500 mb-0.5 leading-none">Comparison</div>
        <div className="inline-flex h-7 items-center rounded-sm border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            data-testid="overview-comparison-base-latest"
            onClick={() => onComparisonChange("base_vs_latest")}
            className={cn(
              "h-6 px-2.5 rounded-sm text-xs whitespace-nowrap transition-colors",
              comparison === "base_vs_latest"
                ? "bg-teal-700 text-white font-semibold shadow-sm"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            Base vs Latest
          </button>
          <button
            type="button"
            data-testid="overview-comparison-selected"
            onClick={() => onComparisonChange("selected")}
            className={cn(
              "h-6 px-2.5 rounded-sm text-xs whitespace-nowrap transition-colors",
              comparison === "selected"
                ? "bg-teal-700 text-white font-semibold shadow-sm"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            Selected period
          </button>
        </div>
      </div>

      {periodTypeOptions.length > 0 && (
        <Field
          label="Period type"
          value={periodType}
          onChange={onPeriodTypeChange}
          options={periodTypeOptions}
          testId="overview-filter-period-type"
        />
      )}

      {comparison === "selected" ? (
        <Field
          label="Period"
          value={latest}
          onChange={onPeriodChange}
          options={periods}
          testId="overview-filter-period"
        />
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end gap-2 min-w-0">
          <Field
            label="Base period"
            value={base}
            onChange={(v) => {
              onBaseChange(v);
              onLatestChange(clampLatestToBase(periods, v, latest));
            }}
            options={periods}
            testId="overview-filter-base"
          />
          <div className="hidden sm:flex h-7 items-center text-slate-400" aria-hidden>
            <ArrowRight className="h-3.5 w-3.5" />
          </div>
          <Field
            label="Latest period"
            value={latest}
            onChange={onLatestChange}
            options={periods}
            disabledOptions={latestDisabled}
            testId="overview-filter-latest"
          />
        </div>
      )}
    </div>
  );
}
