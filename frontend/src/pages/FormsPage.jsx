import { ClipboardList } from "lucide-react";

/** Landing page for the Forms parent section in the sidebar. */
export default function FormsPage() {
  return (
    <div className="mt-4 space-y-4" data-testid="forms-page">
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-center gap-3">
          <ClipboardList className="h-5 w-5 text-teal-300 shrink-0" aria-hidden />
          <div>
            <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
              Forms
            </h1>
            <p className="text-slate-400 mt-1 max-w-xl text-[10px] md:text-[11px] leading-snug">
              Data collection and submission forms will appear here.
            </p>
          </div>
        </div>
      </div>

      <div className="surface-panel rounded-sm p-6 text-center">
        <ClipboardList className="h-8 w-8 text-slate-400 mx-auto" aria-hidden />
        <p className="mt-3 text-sm text-slate-600">No forms are available yet.</p>
        <p className="mt-1 text-xs text-slate-500">New form links will be listed under this section in the sidebar.</p>
      </div>
    </div>
  );
}
