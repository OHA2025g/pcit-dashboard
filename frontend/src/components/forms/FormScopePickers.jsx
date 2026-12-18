import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const Label = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="block text-[13px] font-semibold text-slate-600 mb-1.5">
    {children}<span className="text-rose-600"> *</span>
  </label>
);

/**
 * Range + Unit pickers. When scopeLocked, shows read-only values from the account
 * (no empty Select placeholder flash).
 */
export default function FormScopePickers({
  scopeLocked,
  range,
  unit,
  rangeOptions = [],
  unitOptions = [],
  onRangeChange,
  onUnitChange,
  selectionKey = 0,
  rangeTestId,
  unitTestId,
  rangeId = "form-range",
  unitId = "form-unit",
}) {
  if (scopeLocked) {
    return (
      <>
        <div className="min-w-0">
          <Label htmlFor={rangeId}>Range</Label>
          <Input
            id={rangeId}
            readOnly
            value={range || ""}
            className="text-base h-9 rounded-sm bg-slate-50 border-dashed"
            data-testid={rangeTestId}
          />
        </div>
        <div className="min-w-0">
          <Label htmlFor={unitId}>Unit</Label>
          <Input
            id={unitId}
            readOnly
            value={unit || ""}
            className="text-base h-9 rounded-sm bg-slate-50 border-dashed"
            data-testid={unitTestId}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <div className="min-w-0">
        <Label htmlFor={rangeId}>Range</Label>
        <Select key={`range-${selectionKey}`} value={range || undefined} onValueChange={onRangeChange}>
          <SelectTrigger id={rangeId} className="text-base h-9 rounded-sm" data-testid={rangeTestId}>
            <SelectValue placeholder="Select range" />
          </SelectTrigger>
          <SelectContent className="rounded-sm max-h-72">
            {rangeOptions.map((r) => (
              <SelectItem className="text-base" key={r} value={r}>{r}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="min-w-0">
        <Label htmlFor={unitId}>Unit</Label>
        <Select
          key={`unit-${selectionKey}-${range || "none"}`}
          value={unit || undefined}
          onValueChange={onUnitChange}
          disabled={!range}
        >
          <SelectTrigger id={unitId} className="text-base h-9 rounded-sm" data-testid={unitTestId}>
            <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
          </SelectTrigger>
          <SelectContent className="rounded-sm max-h-72">
            {unitOptions.map((u) => (
              <SelectItem className="text-base" key={u} value={u}>{u}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}
