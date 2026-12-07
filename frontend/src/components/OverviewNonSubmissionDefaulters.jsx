import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Panel } from "@/components/Primitives";
import { useApi, errMsg } from "@/lib/api";
import { monthLabel } from "@/lib/convictionForm";
import { slug } from "@/lib/format";
import { isOverviewDeferredPanelsVisible } from "@/lib/overviewDeferredPanels";

function DefaulterBadge({ badge, noReturn }) {
  if (noReturn) {
    return (
      <span className="inline-flex items-center rounded-sm border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 whitespace-nowrap">
        {badge}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-sm border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800 whitespace-nowrap">
      {badge}
    </span>
  );
}

export default function OverviewNonSubmissionDefaulters() {
  const visible = isOverviewDeferredPanelsVisible();
  const api = useApi();
  const [rows, setRows] = useState([]);
  const [month, setMonth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    setLoading(true);
    api("get", "/forms/compliance")
      .then((res) => {
        if (cancelled) return;
        setRows(res?.defaulters || []);
        setMonth(res?.month || null);
        setError(null);
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [api, visible]);

  if (!visible) return null;

  return (
    <Panel
      title={(
        <span>
          Form Non-submission defaulters
          <span className="text-slate-500 font-normal">
            {" "}— units that have not filed{month ? ` · ${monthLabel(month) || month}` : ""}
          </span>
        </span>
      )}
      testId="overview-non-submission-defaulters"
    >
      {loading && (
        <div className="flex items-center justify-center gap-2 py-8 text-slate-500 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading defaulters…
        </div>
      )}
      {!loading && error && (
        <div className="text-sm text-rose-700 py-4" data-testid="overview-defaulters-error">
          {error}
        </div>
      )}
      {!loading && !error && rows.length === 0 && (
        <div className="text-sm text-slate-500 py-4" data-testid="overview-defaulters-empty">
          All units have filed the required forms for this month.
        </div>
      )}
      {!loading && !error && rows.length > 0 && (
        <div className="divide-y divide-slate-100" data-testid="overview-defaulters-list">
          {rows.map((r) => {
            const noReturn = r.submitted === 0;
            return (
              <div
                key={r.unit}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                data-testid={`overview-defaulter-${slug(r.unit)}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 truncate">{r.unit}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {r.unit_kind || "District"}
                    {r.range ? ` · ${r.range}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <DefaulterBadge badge={r.badge} noReturn={noReturn} />
                  <span className="font-num text-sm font-bold text-rose-700 w-6 text-right">
                    {r.missing}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
