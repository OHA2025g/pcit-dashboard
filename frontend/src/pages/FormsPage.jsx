import { Link } from "react-router-dom";
import { ClipboardList, Scale, ShieldAlert, Timer, Pill, GraduationCap, Shield, ArrowRight, UserRound, MessageSquare } from "lucide-react";

const FORMS = [
  {
    to: "/forms/conviction",
    title: "Conviction",
    description: "Monthly JMFC (excluding specified BNS/IPC sections) and Sessions Court trial and conviction counts.",
    icon: Scale,
    testId: "forms-card-conviction",
  },
  {
    to: "/forms/chargesheet",
    title: "60-90 Days Charge Sheet",
    description: "Monthly registered, within-time, beyond-time and pending chargesheet counts for 60-day and 90-day bands.",
    icon: Timer,
    testId: "forms-card-chargesheet",
  },
  {
    to: "/forms/cybercrime",
    title: "Cyber Crime",
    description: "Monthly cyber fraud cases by type — registered, detected, freeze and recovery amounts.",
    icon: ShieldAlert,
    testId: "forms-card-cybercrime",
  },
  {
    to: "/forms/anti-narcotics",
    title: "Anti-Narcotics",
    description: "Monthly NCORD meeting conducted, Minutes of Meeting upload within 3 days, and auto scoring.",
    icon: Pill,
    testId: "forms-card-anti-narcotics",
  },
  {
    to: "/forms/training",
    title: "Training & Firing",
    description: "Monthly refresher training and firing completion with year-to-date and target %.",
    icon: GraduationCap,
    testId: "forms-card-training",
  },
  {
    to: "/forms/meeting-training-feedback",
    title: "Meeting & Training Feedback",
    description: "Separate monthly feedback for meetings and training conducted — ratings, attendance, and suggestions.",
    icon: MessageSquare,
    testId: "forms-card-feedback",
  },
  {
    to: "/forms/deradicalization",
    title: "Deradicalization - ATS",
    description: "Monthly NATGRID authorised-user access counts and ATC / ATB meeting details for your unit.",
    icon: Shield,
    testId: "forms-card-deradicalization",
  },
  {
    to: "/forms/nodal-contacts",
    title: "Nodal Officers",
    description: "Request updates to Nodal and Asst. Nodal Officer details after a transfer — published after admin approval.",
    icon: UserRound,
    testId: "forms-card-nodal-contacts",
  },
];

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
            <p className="text-slate-400 mt-1 max-w-xl text-[11px] md:text-xs leading-snug">
              Data collection and submission forms for unit monthly entry.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {FORMS.map((f) => (
          <Link
            key={f.to}
            to={f.to}
            data-testid={f.testId}
            className="surface-panel rounded-sm p-4 hover:shadow-md hover:shadow-slate-900/5 transition-shadow group"
          >
            <div className="flex items-start gap-3">
              <f.icon className="h-5 w-5 text-brand-navy shrink-0 mt-0.5" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-semibold text-brand-navy group-hover:text-teal-800 transition-colors">
                  {f.title}
                </div>
                <p className="mt-1 text-[12px] text-slate-600 leading-snug">{f.description}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand-navy">
                  Open form <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
