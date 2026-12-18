import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, Undo2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel } from "@/components/Primitives";
import { useApi, useMe, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";

const EMPTY = {
  nodal_name: "",
  nodal_mobile: "",
  nodal_email: "",
  asst_name: "",
  asst_mobile: "",
  asst_email: "",
  note: "",
};

function formFromContact(contact) {
  if (!contact) return { ...EMPTY };
  return {
    nodal_name: contact.nodal_name || "",
    nodal_mobile: contact.nodal_mobile || "",
    nodal_email: contact.nodal_email || "",
    asst_name: contact.asst_name || "",
    asst_mobile: contact.asst_mobile || "",
    asst_email: contact.asst_email || "",
    note: "",
  };
}

const STATUS = {
  approved: "text-emerald-700 bg-emerald-50",
  rejected: "text-rose-700 bg-rose-50",
  pending: "text-teal-800 bg-teal-50",
  withdrawn: "text-slate-600 bg-slate-100",
};

function Field({ id, label, value, onChange, disabled, required }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span className="text-rose-600"> *</span> : null}
      </Label>
      <Input
        id={id}
        className="rounded-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        data-testid={id}
      />
    </div>
  );
}

function ContactReadonly({ title, name, mobile, email }) {
  return (
    <div className="rounded-sm border border-slate-100 bg-slate-50/60 p-3 space-y-1">
      <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500 font-semibold">{title}</div>
      <div className="text-sm font-medium text-slate-900">{name || "—"}</div>
      <div className="text-xs text-slate-600">{mobile || "No mobile"}{email ? ` · ${email}` : ""}</div>
    </div>
  );
}

export default function NodalContactsPage() {
  const api = useApi();
  const { me } = useMe();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api("get", "/nodal-contacts/mine")
      .then((res) => {
        setData(res);
        if (!res.pending) setForm(formFromContact(res.contact));
      })
      .catch((e) => toast.error(errMsg(e)));
  }, [api]);

  useEffect(() => { load(); }, [load]);

  if (me?.role !== "unit_editor") {
    return <div className="text-sm text-rose-700 mt-10">Unit nodal officers only.</div>;
  }
  if (!data) {
    return (
      <div className="flex items-center gap-2 text-slate-500 mt-20 justify-center">
        <Loader2 className="h-5 w-5 animate-spin" />Loading…
      </div>
    );
  }

  const contact = data.contact || {};
  const pending = data.pending;
  const locked = !!pending;

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async () => {
    setBusy(true);
    try {
      await api("post", "/nodal-contacts/change-requests", {
        data: {
          nodal_name: form.nodal_name.trim(),
          nodal_mobile: form.nodal_mobile.trim() || null,
          nodal_email: form.nodal_email.trim() || null,
          asst_name: form.asst_name.trim() || null,
          asst_mobile: form.asst_mobile.trim() || null,
          asst_email: form.asst_email.trim() || null,
          note: form.note.trim(),
        },
      });
      toast.success("Change request sent for admin approval");
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    if (!pending?.id) return;
    setBusy(true);
    try {
      await api("post", `/nodal-contacts/change-requests/${pending.id}/withdraw`);
      toast.success("Request withdrawn");
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="nodal-contacts-page">
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <UserRound className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
              Nodal Officer Details
            </h1>
            <p className="text-slate-400 mt-1 max-w-2xl text-[11px] md:text-xs leading-snug">
              {contact.org_unit} · {contact.org_range}. After a transfer, request updated Nodal and Asst. Nodal details.
              Changes appear on the portal only after an administrator approves.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Live on portal" subtitle="Currently published details for your unit" testId="nodal-live-panel">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ContactReadonly
              title="Nodal Officer"
              name={contact.nodal_name}
              mobile={contact.nodal_mobile}
              email={contact.nodal_email}
            />
            <ContactReadonly
              title="Asst. Nodal Officer"
              name={contact.asst_name}
              mobile={contact.asst_mobile}
              email={contact.asst_email}
            />
          </div>
        </Panel>

        <Panel
          title={pending ? "Awaiting approval" : "Request a change"}
          subtitle={pending ? `Submitted ${fmtDate(pending.proposed_at)}` : "Edit both officers if needed, then submit"}
          testId="nodal-request-panel"
        >
          {pending ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Your update is waiting for admin approval. Portal details stay unchanged until then.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-sm border border-slate-100 p-3 space-y-1">
                  <div className="font-semibold text-slate-700">Proposed Nodal</div>
                  <div>{pending.proposed?.nodal_name || "—"}</div>
                  <div className="text-slate-500">{pending.proposed?.nodal_mobile || "—"} · {pending.proposed?.nodal_email || "—"}</div>
                </div>
                <div className="rounded-sm border border-slate-100 p-3 space-y-1">
                  <div className="font-semibold text-slate-700">Proposed Asst. Nodal</div>
                  <div>{pending.proposed?.asst_name || "—"}</div>
                  <div className="text-slate-500">{pending.proposed?.asst_mobile || "—"} · {pending.proposed?.asst_email || "—"}</div>
                </div>
              </div>
              {pending.note ? <p className="text-xs text-slate-500">Note: {pending.note}</p> : null}
              <Button type="button" variant="outline" className="rounded-sm" disabled={busy} onClick={withdraw} data-testid="nodal-withdraw-btn">
                <Undo2 className="h-4 w-4 mr-1.5" />Withdraw request
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field id="nodal-name" label="Nodal Officer (Name & Designation)" value={form.nodal_name} onChange={(v) => setField("nodal_name", v)} disabled={locked} required />
                <Field id="nodal-mobile" label="Nodal Mobile" value={form.nodal_mobile} onChange={(v) => setField("nodal_mobile", v)} disabled={locked} />
                <Field id="nodal-email" label="Nodal Email" value={form.nodal_email} onChange={(v) => setField("nodal_email", v)} disabled={locked} />
                <Field id="asst-name" label="Asst. Nodal Officer (Name & Designation)" value={form.asst_name} onChange={(v) => setField("asst_name", v)} disabled={locked} />
                <Field id="asst-mobile" label="Asst. Nodal Mobile" value={form.asst_mobile} onChange={(v) => setField("asst_mobile", v)} disabled={locked} />
                <Field id="asst-email" label="Asst. Nodal Email" value={form.asst_email} onChange={(v) => setField("asst_email", v)} disabled={locked} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nodal-note">Reason / transfer note</Label>
                <Input
                  id="nodal-note"
                  className="rounded-sm"
                  value={form.note}
                  onChange={(e) => setField("note", e.target.value)}
                  placeholder="e.g. Nodal officer transferred w.e.f. …"
                  data-testid="nodal-note"
                />
              </div>
              <Button
                type="button"
                className="rounded-sm bg-brand-navy hover:bg-brand-navy/90"
                disabled={busy || !form.nodal_name.trim()}
                onClick={submit}
                data-testid="nodal-submit-btn"
              >
                <Send className="h-4 w-4 mr-1.5" />{busy ? "Submitting…" : "Submit for approval"}
              </Button>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Recent requests" subtitle="Last decisions for this unit" testId="nodal-history-panel">
        <div className="table-scroll -mx-5 -mb-5">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] tracking-[0.02em] text-slate-500">
              <tr>
                {["Submitted", "Status", "Decided", "Comment"].map((h) => (
                  <th key={h} className="text-left px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data.history || []).map((row) => (
                <tr key={row.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 text-xs font-num whitespace-nowrap">{fmtDate(row.proposed_at)}</td>
                  <td className="px-4 py-2">
                    <span className={`text-xs px-2 py-0.5 rounded-sm font-semibold capitalize ${STATUS[row.status] || STATUS.withdrawn}`}>
                      {row.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-xs">{row.decided_by ? `${row.decided_by} · ${fmtDate(row.decided_at)}` : "—"}</td>
                  <td className="px-4 py-2 text-xs">{row.reason || row.note || "—"}</td>
                </tr>
              ))}
              {(data.history || []).length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500 text-sm">No requests yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
