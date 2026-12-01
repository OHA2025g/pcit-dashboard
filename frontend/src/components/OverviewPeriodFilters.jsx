import { ArrowRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { clampLatestToBase, periodsAtOrBefore } from "@/lib/periodFilters";

const DarkField = ({ label, value, onChange, options, testId, disabledOptions = [] }) => (
  <div className="min-w-0">
    <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-400 mb-1.5">{label}</div>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className="h-9 rounded-sm bg-[#0B1220] text-sm text-white border-slate-600 focus:ring-2 focus:ring-teal-500/40"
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
      className="flex flex-col lg:flex-row lg:flex-wrap lg:items-end gap-3 lg:gap-4"
      data-testid="overview-period-filters"
    >
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-400 mb-1.5">Comparison</div>
        <div className="inline-flex h-9 items-center rounded-sm border border-slate-600 bg-[#0B1220] p-0.5">
          <button
            type="button"
            data-testid="overview-comparison-selected"
            onClick={() => onComparisonChange("selected")}
            className={cn(
              "h-8 px-3 rounded-sm text-sm whitespace-nowrap transition-colors",
              comparison === "selected"
                ? "bg-teal-700 text-white font-semibold"
                : "text-slate-300 hover:text-white",
            )}
          >
            Selected period
          </button>
          <button
            type="button"
            data-testid="overview-comparison-base-latest"
            onClick={() => onComparisonChange("base_vs_latest")}
            className={cn(
              "h-8 px-3 rounded-sm text-sm whitespace-nowrap transition-colors",
              comparison === "base_vs_latest"
                ? "bg-teal-700 text-white font-semibold"
                : "text-slate-300 hover:text-white",
            )}
          >
            Base vs Latest
          </button>
        </div>
      </div>

      {periodTypeOptions.length > 0 && (
        <DarkField
          label="Period type"
          value={periodType}
          onChange={onPeriodTypeChange}
          options={periodTypeOptions}
          testId="overview-filter-period-type"
        />
      )}

      {comparison === "selected" ? (
        <DarkField
          label="Period"
          value={latest}
          onChange={onPeriodChange}
          options={periods}
          testId="overview-filter-period"
        />
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 min-w-0">
          <DarkField
            label="Base period"
            value={base}
            onChange={(v) => {
              onBaseChange(v);
              onLatestChange(clampLatestToBase(periods, v, latest));
            }}
            options={periods}
            testId="overview-filter-base"
          />
          <div className="hidden sm:flex h-9 items-center text-slate-500 pb-0.5" aria-hidden>
            <ArrowRight className="h-4 w-4" />
          </div>
          <DarkField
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
