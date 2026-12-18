import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/Primitives";
import { useApi, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";

const STATUS = {
  approved: "text-emerald-700 bg-emerald-50",
  rejected: "text-rose-700 bg-rose-50",
  pending: "text-teal-800 bg-teal-50",
  withdrawn: "text-slate-600 bg-slate-100",
};

function DiffBlock({ label, before, after }) {
  const changed = (before || "") !== (after || "");
  return (
    <div className={`rounded-sm border p-3 text-xs space-y-1 ${changed ? "border-teal-200 bg-teal-50/50" : "border-slate-100"}`}>
      <div className="font-semibold text-slate-700">
        {label}
        {changed ? <span className="ml-2 text-[10px] uppercase tracking-wide text-teal-700">Changed</span> : null}
      </div>
      <div className="text-slate-500">Was: {before || "—"}</div>
      <div className={changed ? "text-slate-900 font-medium" : "text-slate-600"}>New: {after || "—"}</div>
    </div>
  );
}

export default function NodalContactsTab() {
  const api = useApi();
  const [requests, setRequests] = useState(null);
  const [contacts, setContacts] = useState(null);
  const [reasons, setReasons] = useState({});
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const [reqRes, contactRes] = await Promise.all([
        api("get", "/nodal-contacts/change-requests", { params: { status: "all" } }),
        api("get", "/nodal-contacts"),
      ]);
      setRequests(reqRes.requests || []);
      setContacts(contactRes.contacts || []);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  if (!requests || !contacts) {
    return (
      <div className="flex items-center gap-2 text-slate-500 mt-10 justify-center">
        <Loader2 className="h-5 w-5 animate-spin" />Loading…
      </div>
    );
  }

  const pending = requests.filter((r) => r.status === "pending");

  const decide = async (id, action) => {
    const reason = (reasons[id] || "").trim();
    if (action === "reject" && !reason) {
      toast.error("Give a reason for rejecting");
      return;
    }
    setBusyId(id);
    try {
      await api("post", `/nodal-contacts/change-requests/${id}/${action}`, { data: { reason } });
      toast.success(action === "approve" ? "Approved — portal details updated" : "Request rejected");
      setReasons((prev) => ({ ...prev, [id]: "" }));
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="admin-nodal-tab">
      <Panel
        title="Pending transfer updates"
        subtitle="Approve to publish new Nodal / Asst. Nodal details on the portal"
        testId="admin-nodal-pending"
      >
        {pending.length === 0 ? (
          <div className="text-sm text-slate-600">No change requests waiting.</div>
        ) : (
          <div className="space-y-4">
            {pending.map((req) => (
              <div key={req.id} className="rounded-sm border border-slate-100 p-4 space-y-3" data-testid={`nodal-req-${req.id}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="font-display font-semibold text-slate-900">{req.org_unit}</div>
                    <div className="text-xs text-slate-500">{req.org_range} · by {req.proposed_by} · {fmtDate(req.proposed_at)}</div>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-sm font-semibold capitalize ${STATUS.pending}`}>pending</span>
                </div>
                {req.note ? <p className="text-xs text-slate-600">Note: {req.note}</p> : null}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <DiffBlock label="Nodal name" before={req.current?.nodal_name} after={req.proposed?.nodal_name} />
                  <DiffBlock label="Nodal mobile" before={req.current?.nodal_mobile} after={req.proposed?.nodal_mobile} />
                  <DiffBlock label="Nodal email" before={req.current?.nodal_email} after={req.proposed?.nodal_email} />
                  <DiffBlock label="Asst. name" before={req.current?.asst_name} after={req.proposed?.asst_name} />
                  <DiffBlock label="Asst. mobile" before={req.current?.asst_mobile} after={req.proposed?.asst_mobile} />
                  <DiffBlock label="Asst. email" before={req.current?.asst_email} after={req.proposed?.asst_email} />
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                  <Input
                    className="rounded-sm max-w-md"
                    placeholder="Comment (required to reject)"
                    value={reasons[req.id] || ""}
                    onChange={(e) => setReasons((prev) => ({ ...prev, [req.id]: e.target.value }))}
                    data-testid={`nodal-reason-${req.id}`}
                  />
                  <Button
                    disabled={busyId === req.id}
                    className="rounded-sm bg-emerald-700 hover:bg-emerald-800"
                    onClick={() => decide(req.id, "approve")}
                    data-testid={`nodal-approve-${req.id}`}
                  >
                    <Check className="h-4 w-4 mr-1.5" />Approve & publish
                  </Button>
                  <Button
                    disabled={busyId === req.id || !(reasons[req.id] || "").trim()}
                    variant="outline"
                    className="rounded-sm text-rose-700 border-rose-300"
                    onClick={() => decide(req.id, "reject")}
                    data-testid={`nodal-reject-${req.id}`}
                  >
                    <X className="h-4 w-4 mr-1.5" />Reject
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Live unit directory" subtitle="Published Nodal and Asst. Nodal contacts" testId="admin-nodal-directory">
        <div className="table-scroll -mx-5 -mb-5">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] tracking-[0.02em] text-slate-500">
              <tr>
                {["Unit", "Nodal Officer", "Asst. Nodal Officer", "Updated"].map((h) => (
                  <th key={h} className="text-left px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id || `${c.org_range}-${c.org_unit}`} className="border-t border-slate-100 align-top">
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{c.org_unit}</div>
                    <div className="text-xs text-slate-500">{c.org_range}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    <div className="font-medium text-sm text-slate-800">{c.nodal_name || "—"}</div>
                    <div className="text-slate-500">{c.nodal_mobile || "—"}{c.nodal_email ? ` · ${c.nodal_email}` : ""}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    <div className="font-medium text-sm text-slate-800">{c.asst_name || "—"}</div>
                    <div className="text-slate-500">{c.asst_mobile || "—"}{c.asst_email ? ` · ${c.asst_email}` : ""}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">{fmtDate(c.updated_at)}</td>
                </tr>
              ))}
              {contacts.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500 text-sm">No contacts yet — seed nodal users or wait for first request.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Request history" subtitle="All nodal contact change requests" testId="admin-nodal-history">
        <div className="table-scroll -mx-5 -mb-5">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] tracking-[0.02em] text-slate-500">
              <tr>
                {["Unit", "Submitted", "By", "Status", "Decided", "Comment"].map((h) => (
                  <th key={h} className="text-left px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 text-xs">
                    <div className="font-medium text-sm">{r.org_unit}</div>
                    <div className="text-slate-500">{r.org_range}</div>
                  </td>
                  <td className="px-4 py-2 text-xs font-num whitespace-nowrap">{fmtDate(r.proposed_at)}</td>
                  <td className="px-4 py-2 text-xs">{r.proposed_by}</td>
                  <td className="px-4 py-2">
                    <span className={`text-xs px-2 py-0.5 rounded-sm font-semibold capitalize ${STATUS[r.status] || STATUS.withdrawn}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-xs">{r.decided_by || "—"}</td>
                  <td className="px-4 py-2 text-xs">{r.reason || r.note || "—"}</td>
                </tr>
              ))}
              {requests.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500 text-sm">No requests yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
