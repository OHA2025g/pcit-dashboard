import { useState } from "react";
import { FileText, Info } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toProperCase } from "@/lib/format";
import { exportExplainLogic } from "@/lib/exports";

export default function ChartExplainButton({
  explain,
  testId,
  eyebrow = "How this graph works",
  /** sm = very small control for dense gauge cards */
  size = "md",
  className,
  /** Optional key/value context printed on the PDF (filters, live score, etc.) */
  pdfContext,
}) {
  const [open, setOpen] = useState(false);
  if (!explain) return null;

  const compact = size === "sm";
  const dense = Boolean(
    (explain.parameters && explain.parameters.length > 4)
    || (explain.expression && String(explain.expression).length > 180)
    || (explain.steps && explain.steps.length > 4),
  );

  const downloadPdf = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    exportExplainLogic({
      title: explain.title ? toProperCase(explain.title) : "Score logic",
      description: explain.description,
      expression: explain.expression,
      parameters: explain.parameters,
      steps: explain.steps,
      example: explain.example,
      eyebrow,
      context: pdfContext || {},
    });
  };

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        aria-label={`How ${explain.title ? toProperCase(explain.title) : "this chart"} is calculated`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={cn(
          "shrink-0 inline-flex items-center justify-center rounded-sm border border-slate-200 bg-white text-slate-500 hover:text-brand-navy hover:border-teal-600 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 transition-colors",
          compact ? "h-4 w-4" : "h-6 w-6",
          className,
        )}
      >
        <Info className={compact ? "h-2.5 w-2.5" : "h-3.5 w-3.5"} strokeWidth={2.25} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className={cn(
            "max-h-[85vh] overflow-y-auto rounded-sm",
            dense ? "max-w-2xl" : "max-w-lg",
          )}
          data-testid={testId ? `${testId}-dialog` : "chart-explain-dialog"}
        >
          <DialogHeader>
            <div className="flex flex-wrap items-start justify-between gap-2 pr-6">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] tracking-[0.02em] font-semibold text-teal-700">{eyebrow}</div>
                <DialogTitle className="font-display text-xl leading-snug">
                  {explain.title ? toProperCase(explain.title) : ""}
                </DialogTitle>
                <DialogDescription className="text-sm text-slate-600 leading-relaxed">
                  {explain.description}
                </DialogDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-sm shrink-0"
                onClick={downloadPdf}
                data-testid={testId ? `${testId}-download-pdf` : "chart-explain-download-pdf"}
              >
                <FileText className="h-4 w-4 mr-1.5" />
                Download PDF
              </Button>
            </div>
          </DialogHeader>

          {explain.expression && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">Calculation</div>
              <pre className="rounded-sm bg-brand-chrome text-teal-100 px-3 py-2.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap overflow-x-auto">
                {explain.expression}
              </pre>
            </div>
          )}

          {Array.isArray(explain.parameters) && explain.parameters.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">Parameters on this gauge</div>
              <div className="space-y-2.5">
                {explain.parameters.map((p) => (
                  <div
                    key={p.name}
                    className="rounded-sm border border-slate-100 bg-slate-50/80 px-3 py-2.5"
                  >
                    <div className="text-sm font-semibold text-slate-900 leading-snug">{p.name}</div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">{p.logic}</p>
                    {p.formula ? (
                      <pre className="mt-1.5 rounded-sm bg-white border border-slate-100 px-2 py-1.5 font-mono text-[11px] text-slate-800 whitespace-pre-wrap">
                        {p.formula}
                      </pre>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(explain.steps) && explain.steps.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">Calculation steps</div>
              <ol className="list-decimal pl-4 space-y-1.5 text-sm text-slate-700 leading-relaxed">
                {explain.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          )}

          {explain.example && (
            <div className="rounded-sm border border-slate-100 bg-slate-50 px-3 py-2.5 text-[12px] text-slate-600 leading-relaxed">
              <span className="font-semibold text-slate-800">Example · </span>
              {explain.example}
            </div>
          )}

          <div className="pt-1 flex justify-end border-t border-slate-100">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-sm"
              onClick={downloadPdf}
              data-testid={testId ? `${testId}-download-pdf-footer` : "chart-explain-download-pdf-footer"}
            >
              <FileText className="h-4 w-4 mr-1.5" />
              Download logic as PDF
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
