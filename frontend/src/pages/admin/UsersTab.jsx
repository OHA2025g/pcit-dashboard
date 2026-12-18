import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Panel } from "@/components/Primitives";
import { useApi, useMe, errMsg } from "@/lib/api";
import { ROLE_LABELS, fmtDate } from "@/lib/format";

const EMPTY_FORM = {
  name: "",
  email: "",
  username: "",
  mobile: "",
  role: "pending",
  range: "",
  org_range: "",
  org_unit: "",
  password: "",
};

function formFromUser(u) {
  return {
    name: u.name || "",
    email: u.email || "",
    username: u.username || "",
    mobile: u.mobile || "",
    role: u.role || "pending",
    range: u.range || "",
    org_range: u.org_range || "",
    org_unit: u.org_unit || "",
    password: "",
  };
}

export default function UsersTab() {
  const api = useApi();
  const { me } = useMe();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => api("get", "/users").then(setData).catch((e) => toast.error(errMsg(e))), [api]);
  useEffect(() => { load(); }, [load]);

  const unitsByRange = useMemo(() => {
    const map = {};
    (data?.units || []).forEach((item) => {
      const rng = item.range || "";
      const unit = item.unit || "";
      if (!rng || !unit) return;
      if (!map[rng]) map[rng] = [];
      map[rng].push(unit);
    });
    Object.keys(map).forEach((r) => map[r].sort((a, b) => a.localeCompare(b)));
    return map;
  }, [data]);

  const orgRangeOptions = useMemo(
    () => Object.keys(unitsByRange).sort((a, b) => a.localeCompare(b)),
    [unitsByRange],
  );
  const orgUnitOptions = useMemo(
    () => (form.org_range ? (unitsByRange[form.org_range] || []) : []),
    [form.org_range, unitsByRange],
  );

  const openEdit = (u) => {
    setEditing(u);
    setForm(formFromUser(u));
  };

  const closeEdit = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const setField = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "org_range") next.org_unit = "";
      if (key === "role" && value === "range_viewer" && !next.range) {
        next.range = next.org_range || data?.ranges?.[0] || "";
      }
      return next;
    });
  };

  const saveUser = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        username: form.username.trim(),
        mobile: form.mobile.trim(),
        role: form.role,
        range: form.role === "range_viewer" ? form.range : null,
        org_range: form.org_range.trim(),
        org_unit: form.org_unit.trim(),
      };
      if (form.password.trim()) payload.password = form.password;
      await api("patch", `/users/${editing.user_id}`, { data: payload });
      toast.success(`Updated ${payload.username || payload.email}`);
      closeEdit();
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const quickRole = async (u, role, range) => {
    if (role === "range_viewer" && !range) range = data.ranges[0];
    try {
      await api("patch", `/users/${u.user_id}`, {
        data: {
          role,
          range: role === "range_viewer" ? range : null,
          org_range: u.org_range || "",
          org_unit: u.org_unit || "",
          name: u.name || "",
          email: u.email || "",
          username: u.username || "",
          mobile: u.mobile || "",
        },
      });
      toast.success(`${u.email || u.username} → ${ROLE_LABELS[role]}${role === "range_viewer" ? ` (${range})` : ""}`);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!data) return null;

  return (
    <>
      <Panel
        title="Users & Roles"
        subtitle="Admins can edit every account field (name, email, username, mobile, role, unit/range, password). New registrations stay Pending until approved."
      >
        <div className="table-scroll -mx-5 -mb-5">
          <table className="w-full text-sm" data-testid="users-table">
            <thead className="bg-slate-50 text-[11px] tracking-[0.02em] text-slate-500">
              <tr>
                {["User", "Role", "Range / Unit", "Joined", ""].map((h) => (
                  <th key={h || "actions"} className="text-left px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.user_id} className="border-t border-slate-100" data-testid={`user-row-${u.user_id}`}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{u.org_unit || u.username || u.email || u.user_id}</div>
                    <div className="text-xs text-slate-500">
                      {u.name}{u.user_id === me.user_id ? " (you)" : ""}
                      {u.email ? ` · ${u.email}` : ""}
                      {u.username ? ` · ${u.username}` : ""}
                    </div>
                    {u.mobile ? <div className="text-xs text-slate-500">{u.mobile}</div> : null}
                  </td>
                  <td className="px-4 py-2.5 w-52">
                    <Select value={u.role} onValueChange={(r) => quickRole(u, r, u.range)}>
                      <SelectTrigger className="h-8 rounded-sm" data-testid={`user-role-select-${u.user_id}`}><SelectValue /></SelectTrigger>
                      <SelectContent>{data.roles.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-2.5 w-60">
                    {u.role === "range_viewer" ? (
                      <Select value={u.range || ""} onValueChange={(r) => quickRole(u, "range_viewer", r)}>
                        <SelectTrigger className="h-8 rounded-sm" data-testid={`user-range-select-${u.user_id}`}><SelectValue placeholder="Choose range" /></SelectTrigger>
                        <SelectContent>{data.ranges.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                      </Select>
                    ) : u.role === "unit_editor" ? (
                      <span className="text-xs text-slate-500">{[u.org_unit, u.org_range].filter(Boolean).join(" · ") || "Unit locked"}</span>
                    ) : (
                      <span className="text-xs text-slate-500">{u.role === "pending" ? "No access" : "Statewide"}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{fmtDate(u.created_at)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-sm"
                      onClick={() => openEdit(u)}
                      data-testid={`user-edit-${u.user_id}`}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1.5" />
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Dialog open={!!editing} onOpenChange={(open) => { if (!open) closeEdit(); }}>
        <DialogContent className="rounded-sm max-w-lg max-h-[90vh] overflow-y-auto" data-testid="user-edit-dialog">
          <DialogHeader>
            <DialogTitle>Edit user</DialogTitle>
            <DialogDescription>
              Update any field for this account. Leave password blank to keep the current password.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="user-edit-name">Name</Label>
              <Input id="user-edit-name" className="rounded-sm" value={form.name} onChange={(e) => setField("name", e.target.value)} data-testid="user-edit-name" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="user-edit-email">Email</Label>
              <Input id="user-edit-email" type="email" className="rounded-sm" value={form.email} onChange={(e) => setField("email", e.target.value)} data-testid="user-edit-email" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="user-edit-username">Username</Label>
              <Input id="user-edit-username" className="rounded-sm" value={form.username} onChange={(e) => setField("username", e.target.value)} placeholder="mh.akola.sp" data-testid="user-edit-username" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="user-edit-mobile">Mobile</Label>
              <Input id="user-edit-mobile" className="rounded-sm" value={form.mobile} onChange={(e) => setField("mobile", e.target.value)} data-testid="user-edit-mobile" />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(r) => setField("role", r)}>
                <SelectTrigger className="rounded-sm" data-testid="user-edit-role"><SelectValue /></SelectTrigger>
                <SelectContent>{data.roles.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="user-edit-password">New password</Label>
              <Input id="user-edit-password" type="password" className="rounded-sm" value={form.password} onChange={(e) => setField("password", e.target.value)} placeholder="Leave blank to keep" data-testid="user-edit-password" />
            </div>
            <div className="space-y-1.5">
              <Label>Org range</Label>
              <Select value={form.org_range || undefined} onValueChange={(r) => setField("org_range", r)}>
                <SelectTrigger className="rounded-sm" data-testid="user-edit-org-range"><SelectValue placeholder="Select range" /></SelectTrigger>
                <SelectContent>
                  {orgRangeOptions.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Org unit</Label>
              <Select value={form.org_unit || undefined} onValueChange={(u) => setField("org_unit", u)} disabled={!form.org_range}>
                <SelectTrigger className="rounded-sm" data-testid="user-edit-org-unit"><SelectValue placeholder={form.org_range ? "Select unit" : "Select range first"} /></SelectTrigger>
                <SelectContent>
                  {orgUnitOptions.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {form.role === "range_viewer" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Dashboard range scope</Label>
                <Select value={form.range || undefined} onValueChange={(r) => setField("range", r)}>
                  <SelectTrigger className="rounded-sm" data-testid="user-edit-range"><SelectValue placeholder="Choose range" /></SelectTrigger>
                  <SelectContent>{data.ranges.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" className="rounded-sm" onClick={closeEdit} disabled={saving}>Cancel</Button>
            <Button type="button" className="rounded-sm bg-brand-navy hover:bg-brand-navy/90" onClick={saveUser} disabled={saving} data-testid="user-edit-save">
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
