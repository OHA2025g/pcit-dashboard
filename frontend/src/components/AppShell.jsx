import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutGrid, Scale, Timer, PhoneCall, GraduationCap, Users, CarFront,
  Settings2, Loader2, Clock, Stamp, Mail, LogOut, X, ClipboardList, ChevronDown, ShieldAlert, Pill, Shield, UserRound, MessageSquare,
} from "lucide-react";
import { useApi, useMe } from "@/lib/api";
import { migrateLocalFormRecords } from "@/lib/formCompliance";
import { useAuth } from "@/components/auth/AuthProvider";
import { ROLE_LABELS } from "@/lib/format";
import { LOGOUT } from "@/constants/testIds/auth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useIsMobileNav } from "@/hooks/useMediaQuery";

const DASHBOARD_ROLES = ["admin", "approver", "state_viewer", "range_viewer"];
const NAV_HIDDEN = new Set(["/antf"]);
const NAV_ALL = [
  { to: "/", label: "Overview", icon: LayoutGrid, end: true, id: "nav-overview", roles: DASHBOARD_ROLES },
  { to: "/conviction", label: "Conviction", icon: Scale, id: "nav-conviction", roles: DASHBOARD_ROLES },
  { to: "/timeliness", label: "60-90 Days Charge Sheet", title: "60-90 Days Charge Sheet", icon: Timer, id: "nav-timeliness", roles: DASHBOARD_ROLES },
  { to: "/112", label: "112", title: "112 Performance", icon: PhoneCall, id: "nav-112", roles: DASHBOARD_ROLES },
  { to: "/hsp", label: "HSP", title: "HSP Performance", icon: CarFront, id: "nav-hsp", roles: DASHBOARD_ROLES },
  { to: "/cybercrime", label: "Cyber Crime", title: "Cyber Crime Performance", icon: ShieldAlert, id: "nav-cybercrime", roles: DASHBOARD_ROLES },
  { to: "/training", label: "Training", title: "Training Performance", icon: GraduationCap, id: "nav-training", roles: DASHBOARD_ROLES },
  { to: "/antf", label: "ANTF", title: "ANTF Meetings", icon: Users, id: "nav-antf", roles: DASHBOARD_ROLES },
  { to: "/reports", label: "Reports", icon: Mail, id: "nav-reports", roles: ["admin", "approver", "state_viewer"] },
  { to: "/approvals", label: "Approvals", icon: Stamp, id: "nav-approvals", roles: ["admin", "approver"] },
  { to: "/admin", label: "Admin", icon: Settings2, id: "nav-admin", roles: ["admin"] },
];
const NAV = NAV_ALL.filter((item) => !NAV_HIDDEN.has(item.to));

/** Parent section: Forms (children can be extended later). */
const FORMS_SECTION = {
  id: "forms",
  label: "Forms",
  icon: ClipboardList,
  items: [
    { to: "/forms/conviction", label: "Conviction", icon: Scale, id: "nav-forms-conviction" },
    { to: "/forms/chargesheet", label: "60-90 Charge Sheet", title: "60-90 Days Charge Sheet", icon: Timer, id: "nav-forms-chargesheet" },
    { to: "/forms/cybercrime", label: "Cyber Crime", icon: ShieldAlert, id: "nav-forms-cybercrime" },
    { to: "/forms/anti-narcotics", label: "Anti-Narcotics", icon: Pill, id: "nav-forms-anti-narcotics" },
    { to: "/forms/training", label: "Training & Firing", title: "Training & Firing", icon: GraduationCap, id: "nav-forms-training" },
    { to: "/forms/meeting-training-feedback", label: "Meeting & Training Feedback", title: "Meeting & Training Conducted Feedback", icon: MessageSquare, id: "nav-forms-feedback" },
    { to: "/forms/deradicalization", label: "Deradicalization ATS", title: "Deradicalization - ATS", icon: Shield, id: "nav-forms-deradicalization" },
    { to: "/forms/nodal-contacts", label: "Nodal Officers", title: "Nodal & Asst. Nodal Officer details", icon: UserRound, id: "nav-forms-nodal", roles: ["unit_editor"] },
  ],
};

const SIDEBAR_EXPANDED = 208;
const SIDEBAR_COLLAPSED = 64;

const PendingScreen = ({ me }) => (
  <div className="max-w-xl mx-auto mt-10 sm:mt-24 surface-panel p-6 sm:p-10 rounded-sm rise" data-testid="pending-approval-screen">
    <Clock className="h-8 w-8 text-teal-700" />
    <h2 className="font-display text-xl sm:text-2xl font-semibold mt-4">Awaiting Access Approval</h2>
    <p className="text-sm text-slate-600 mt-3">You are signed in as <b>{me.email}</b>. An administrator must assign you a State viewer or Range viewer role before you can see performance data.</p>
  </div>
);

function NavItem({ item, expanded, onNavigate }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={item.title || item.label}
      data-testid={item.id}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          "relative flex items-center h-9 rounded-sm text-[12.5px] transition-colors",
          expanded ? "gap-2 px-2" : "justify-center px-0",
          isActive ? "text-white" : "text-slate-400 hover:text-white hover:bg-white/5",
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="nav-active"
              className="absolute inset-0 rounded-sm bg-white/10 border border-white/5"
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
            />
          )}
          {isActive && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-teal-400" />
          )}
          <span className={cn("relative flex items-center min-w-0", expanded ? "gap-2" : "justify-center")}>
            <item.icon className="h-4 w-4 shrink-0" />
            {expanded && <span className="truncate leading-tight">{item.label}</span>}
          </span>
        </>
      )}
    </NavLink>
  );
}

export default function AppShell() {
  const { me, error } = useMe();
  const api = useApi();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobileNav();
  const [drawerOpen, setDrawerOpen] = useState(() => (
    typeof window !== "undefined" ? !window.matchMedia("(max-width: 1023px)").matches : true
  ));
  const [formsOpen, setFormsOpen] = useState(true);

  useEffect(() => {
    if (isMobile) setDrawerOpen(false);
    else setDrawerOpen(true);
  }, [isMobile]);

  useEffect(() => {
    if (!isMobile || !drawerOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isMobile, drawerOpen]);

  useEffect(() => {
    if (location.pathname.startsWith("/forms")) setFormsOpen(true);
  }, [location.pathname]);

  useEffect(() => {
    if (!me || me.role !== "unit_editor") return;
    // Unit form fillers only use Forms — redirect away from dashboard routes.
    if (!location.pathname.startsWith("/forms") && location.pathname !== "/uat") {
      navigate("/forms/conviction", { replace: true });
    }
  }, [me, location.pathname, navigate]);

  useEffect(() => {
    if (!me?.user_id || me.role !== "unit_editor") return undefined;
    migrateLocalFormRecords(api, me.user_id).catch(() => {});
    return undefined;
  }, [api, me?.user_id, me?.role]);

  const onLogout = async () => {
    await logout();
    navigate("/sign-in", { replace: true });
  };

  const closeMobileNav = () => {
    if (isMobile) setDrawerOpen(false);
  };

  const navExpanded = isMobile || drawerOpen;

  const navItems = me && me.role !== "pending"
    ? NAV.filter((n) => !n.roles || n.roles.includes(me.role))
    : [];

  const formsItems = useMemo(() => {
    if (!me || me.role === "pending") return [];
    return FORMS_SECTION.items.filter((n) => !n.roles || n.roles.includes(me.role));
  }, [me]);

  const formsActive = location.pathname.startsWith("/forms");

  const sidebarInner = (
    <div
      className="h-full flex flex-col relative bg-brand-chrome text-white"
      style={{ width: isMobile ? SIDEBAR_EXPANDED : (drawerOpen ? SIDEBAR_EXPANDED : SIDEBAR_COLLAPSED) }}
    >
      <div className="absolute inset-0 grid-texture opacity-40 pointer-events-none" />

      {isMobile && (
        <div className="relative flex items-center justify-between gap-2 px-3 h-14 border-b border-white/10 shrink-0">
          <div className="text-sm font-semibold truncate">Menu</div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-sm hover:bg-white/10"
            aria-label="Close navigation"
            data-testid="nav-drawer-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {(navItems.length > 0 || formsItems.length > 0) && (
        <nav
          className={cn(
            "relative flex-1 overflow-y-auto py-3 space-y-0.5",
            navExpanded ? "px-2" : "px-1.5",
          )}
          data-testid="app-nav"
        >
          {navItems.map((n) => (
            <NavItem key={n.to} item={n} expanded={navExpanded} onNavigate={closeMobileNav} />
          ))}

          {formsItems.length > 0 && (
            <div className="pt-2 mt-1.5 border-t border-white/10" data-testid="nav-section-forms">
              <button
                type="button"
                data-testid="nav-forms-parent"
                title={FORMS_SECTION.label}
                aria-expanded={formsOpen}
                onClick={() => {
                  if (!navExpanded) {
                    navigate(formsItems[0]?.to || "/forms/conviction");
                    closeMobileNav();
                    return;
                  }
                  setFormsOpen((open) => !open);
                }}
                className={cn(
                  "relative flex items-center h-9 w-full rounded-sm text-[12.5px] transition-colors",
                  navExpanded ? "gap-2 px-2" : "justify-center px-0",
                  formsActive ? "text-white" : "text-slate-400 hover:text-white hover:bg-white/5",
                )}
              >
                <FORMS_SECTION.icon className="h-4 w-4 shrink-0" />
                {navExpanded && (
                  <>
                    <span className="truncate leading-tight font-semibold uppercase tracking-[0.12em] text-[11px] flex-1 text-left">
                      {FORMS_SECTION.label}
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 opacity-70 transition-transform",
                        formsOpen ? "rotate-0" : "-rotate-90",
                      )}
                    />
                  </>
                )}
              </button>

              {navExpanded && formsOpen && (
                <div className="mt-0.5 space-y-0.5 pl-2 border-l border-white/10 ml-3">
                  {formsItems.map((n) => (
                    <NavItem key={n.to} item={n} expanded={navExpanded} onNavigate={closeMobileNav} />
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>
      )}

      <div className={cn("relative shrink-0 border-t border-white/5 py-2.5 space-y-1.5", (isMobile || drawerOpen) ? "px-2" : "px-1.5")}>
        {me && (isMobile || drawerOpen) && (
          <div className="px-0.5 space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] border border-teal-500/40 text-teal-300 px-1.5 py-0.5 rounded-sm bg-teal-500/5">
              {ROLE_LABELS[me.role]}{me.org_range ? ` · ${me.org_range}` : me.range ? ` · ${me.range}` : ""}
            </div>
            <div className="text-[11px] text-slate-400 truncate" title={me.org_unit || me.name || me.email}>
              {me.org_unit || me.name || me.email}
            </div>
          </div>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onLogout}
          className={cn(
            "h-8 text-slate-300 hover:text-white hover:bg-white/10 rounded-sm",
            (isMobile || drawerOpen) ? "w-full justify-start px-2" : "w-full justify-center px-0",
          )}
          title="Sign out"
        >
          <LogOut className="h-4 w-4" />
          {(isMobile || drawerOpen) && <span className="ml-1.5 text-[12.5px]">Sign out</span>}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col overflow-x-clip">
      <header
        className="bg-brand-chrome text-white sticky top-0 z-40 border-b border-slate-800 relative overflow-hidden pt-[env(safe-area-inset-top)]"
        data-testid="app-header"
      >
        <div className="absolute inset-0 grid-texture opacity-40 pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-teal-500/45 to-transparent" />
        <div className="relative px-3 md:px-5 h-14 flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setDrawerOpen((open) => !open)}
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 rounded-sm px-1 py-1 -ml-1 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50 transition-colors"
            data-testid="nav-drawer-toggle"
            aria-label={drawerOpen ? "Collapse navigation menu" : "Expand navigation menu"}
            aria-expanded={drawerOpen}
            title={drawerOpen ? "Collapse menu" : "Expand menu"}
          >
            <img
              src="/maharashtra-police-logo.png"
              alt="Maharashtra Police"
              className="h-8 w-8 rounded-full object-cover shrink-0"
              data-testid="app-logo"
            />
            <div className="leading-tight min-w-0 text-left">
              <div className="font-display font-bold text-sm tracking-tight truncate">Police Performance</div>
              <div className="text-[11px] uppercase tracking-[0.2em] text-teal-400">Dashboard</div>
            </div>
          </button>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
            {me && (
              <span
                className="hidden sm:inline-flex items-center gap-2 text-xs border border-teal-500/40 text-teal-300 px-2.5 py-1 rounded-sm bg-teal-500/5"
                data-testid="role-badge"
              >
                {ROLE_LABELS[me.role]}{me.org_range ? ` · ${me.org_range}` : me.range ? ` · ${me.range}` : ""}
              </span>
            )}
            {me && (
              <span className="hidden lg:inline text-xs text-slate-400 max-w-[160px] truncate" data-testid="user-email" title={me.org_unit || me.name || me.email}>
                {me.org_unit || me.name || me.email}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onLogout}
              className="h-8 px-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-sm"
              data-testid={LOGOUT.button}
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="ml-1.5 hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 min-w-0">
        {/* Desktop sidebar */}
        {!isMobile && (
          <motion.aside
            initial={false}
            animate={{ width: drawerOpen ? SIDEBAR_EXPANDED : SIDEBAR_COLLAPSED }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            className="shrink-0 overflow-hidden border-r border-slate-800 sticky top-[calc(3.5rem+env(safe-area-inset-top))] h-[calc(100dvh-3.5rem-env(safe-area-inset-top))]"
            data-testid="app-sidebar"
            data-collapsed={!drawerOpen || undefined}
          >
            {sidebarInner}
          </motion.aside>
        )}

        {/* Mobile overlay sidebar */}
        <AnimatePresence>
          {isMobile && drawerOpen && (
            <>
              <motion.div
                key="nav-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 bg-slate-950/50 backdrop-blur-[2px]"
                onClick={() => setDrawerOpen(false)}
                data-testid="nav-drawer-backdrop"
              />
              <motion.aside
                key="nav-drawer"
                initial={{ x: -SIDEBAR_EXPANDED }}
                animate={{ x: 0 }}
                exit={{ x: -SIDEBAR_EXPANDED }}
                transition={{ type: "spring", stiffness: 380, damping: 36 }}
                className="fixed left-0 top-[calc(3.5rem+env(safe-area-inset-top))] bottom-0 z-50 w-[min(100vw-3rem,240px)] max-w-[85vw] shadow-2xl border-r border-slate-800 pb-[env(safe-area-inset-bottom)]"
                data-testid="app-sidebar"
                data-mobile="true"
              >
                {sidebarInner}
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        <div className="flex-1 min-w-0 flex flex-col">
          <div className="h-2 sm:h-3 bg-gradient-to-b from-brand-chrome/10 to-transparent pointer-events-none" />
          <main className="px-3 sm:px-4 md:px-6 lg:px-8 pb-[max(2rem,env(safe-area-inset-bottom))] md:pb-[max(2.5rem,env(safe-area-inset-bottom))] max-w-[1600px] w-full mx-auto flex-1 min-w-0 overflow-x-clip">
            {error && <div className="text-rose-700 text-sm" data-testid="me-error">{error}</div>}
            {!me && !error && (
              <div className="flex items-center gap-2 text-slate-500 mt-20 justify-center">
                <Loader2 className="h-5 w-5 animate-spin" /> Loading your access…
              </div>
            )}
            {me && (me.role === "pending" ? <PendingScreen me={me} /> : <Outlet />)}
          </main>
        </div>
      </div>
    </div>
  );
}
