import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const thClass = "text-left font-semibold px-3 py-2 whitespace-nowrap";

/** Table header cells for Auto saved / Submitted / Modified. */
export function FormTimestampHeaders({ rowSpan }) {
  const props = rowSpan ? { rowSpan } : {};
  return (
    <>
      <th className={cn(thClass, rowSpan && "align-bottom")} {...props}>Auto saved</th>
      <th className={cn(thClass, rowSpan && "align-bottom")} {...props}>Submitted</th>
      <th className={cn(thClass, rowSpan && "align-bottom")} {...props}>Modified</th>
    </>
  );
}

/** Body cells for a month row. Pass draftAutoSavedAt for pending drafts. */
export function FormTimestampCells({ record, draftAutoSavedAt }) {
  const autoSaved = record?.autoSavedAt ?? draftAutoSavedAt ?? null;
  const submitted = record?.submittedAt ?? (record ? record.at : null) ?? null;
  const modified = record?.modifiedAt ?? (record ? record.at : null) ?? null;
  return (
    <>
      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{fmtDate(autoSaved)}</td>
      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{fmtDate(submitted)}</td>
      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{fmtDate(modified)}</td>
    </>
  );
}

/** Empty footer cells aligning under the three timestamp columns. */
export function FormTimestampFooterCells() {
  return (
    <>
      <td className="px-3 py-2" />
      <td className="px-3 py-2" />
      <td className="px-3 py-2" />
    </>
  );
}
