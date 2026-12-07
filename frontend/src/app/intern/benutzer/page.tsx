"use client";

import { useQuery } from "@tanstack/react-query";
import { UserPlus, UsersRound } from "lucide-react";
import { Suspense, useState } from "react";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { Field, SubmitButton, useAction } from "@/components/app/form";
import { PageHeader, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, type Paged } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { STAFF_ROLE } from "@/lib/labels";
import { hasRole, useSession } from "@/lib/session";

type StaffRole = "admin" | "inside_sales" | "field_sales";

interface StaffUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  isDemo: boolean;
  lastLoginAt: string | null;
  roles: StaffRole[];
  customerCount: number;
}

function RolesField({ value, onChange }: { value: StaffRole[]; onChange: (r: StaffRole[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Rollen</legend>
      <div className="flex flex-wrap gap-3">
        {(Object.keys(STAFF_ROLE) as StaffRole[]).map((r) => (
          <label key={r} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={value.includes(r)} onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))} />
            {STAFF_ROLE[r]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function UserDialog({ user, trigger }: { user?: StaffUser; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ email: "", firstName: "", lastName: "", phone: "", roles: (user?.roles ?? ["inside_sales"]) as StaffRole[] });
  const save = useAction(
    () =>
      user
        ? api(`/admin/users/${user.id}`, { method: "PATCH", body: { roles: f.roles } })
        : api("/admin/users", { method: "POST", body: { email: f.email.trim(), firstName: f.firstName.trim(), lastName: f.lastName.trim(), phone: f.phone.trim() || undefined, roles: f.roles } }),
    { success: user ? "Rollen gespeichert." : "Einladung verschickt.", invalidate: [["admin-users"]], onSuccess: () => setOpen(false) },
  );
  const valid = f.roles.length > 0 && (user || (/^\S+@\S+\.\S+$/.test(f.email) && f.firstName.trim() && f.lastName.trim()));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user ? `${user.firstName} ${user.lastName}` : "Mitarbeiter/in einladen"}</DialogTitle>
          <DialogDescription>{user ? user.email : "Die Person erhält einen Einladungslink und legt ihr Passwort selbst fest."}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate();
          }}
        >
          {!user && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Vorname" htmlFor="s-fn" required>
                  <Input id="s-fn" value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} />
                </Field>
                <Field label="Nachname" htmlFor="s-ln" required>
                  <Input id="s-ln" value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />
                </Field>
              </div>
              <Field label="E-Mail" htmlFor="s-mail" required>
                <Input id="s-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              </Field>
              <Field label="Telefon" htmlFor="s-phone">
                <Input id="s-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
              </Field>
            </>
          )}
          <RolesField value={f.roles} onChange={(roles) => setF({ ...f, roles })} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={!valid}>
              {user ? "Speichern" : "Einladen"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Inner() {
  const me = useSession();
  const admin = hasRole(me, "admin");
  const params = useListParams();
  const query = { page: params.page, pageSize: 25, q: params.get("q"), role: params.get("rolle") };
  const q = useQuery({ queryKey: ["admin-users", query], queryFn: () => api<Paged<StaffUser>>("/admin/users", { query }), placeholderData: (p) => p });
  const toggle = useAction((u: StaffUser) => api(`/admin/users/${u.id}`, { method: "PATCH", body: { isActive: !u.isActive } }), { success: "Status geändert.", invalidate: [["admin-users"]] });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder="Name oder E-Mail" />
        <FilterSelect label="Rolle" value={params.get("rolle")} onChange={(rolle) => params.set({ rolle })} options={Object.entries(STAFF_ROLE).map(([value, label]) => ({ value, label }))} />
        {admin && (
          <div className="sm:ml-auto">
            <UserDialog
              trigger={
                <Button>
                  <UserPlus /> Einladen
                </Button>
              }
            />
          </div>
        )}
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={UsersRound} title="Keine Mitarbeitenden gefunden" />}>
        {(d) => (
          <>
            <DataTable
              caption="Mitarbeitende"
              rows={d.items}
              rowKey={(u) => u.id}
              columns={[
                {
                  key: "name",
                  header: "Name",
                  primary: true,
                  cell: (u) => (
                    <span>
                      <span className="block font-medium">
                        {u.firstName} {u.lastName} {u.isDemo && <ToneBadge tone="warning">Demo</ToneBadge>}
                      </span>
                      <span className="text-xs text-muted-foreground">{u.email}</span>
                    </span>
                  ),
                },
                {
                  key: "roles",
                  header: "Rollen",
                  cell: (u) => (
                    <span className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <ToneBadge key={r} tone={r === "admin" ? "primary" : "neutral"}>
                          {STAFF_ROLE[r]}
                        </ToneBadge>
                      ))}
                    </span>
                  ),
                },
                { key: "cust", header: "Kunden", align: "right", hideOnMobile: true, cell: (u) => (u.roles.includes("field_sales") ? u.customerCount : "–") },
                { key: "last", header: "Letzte Anmeldung", hideOnMobile: true, cell: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "nie") },
                { key: "state", header: "Status", cell: (u) => (u.isActive ? <ToneBadge tone="success">aktiv</ToneBadge> : <ToneBadge tone="danger">gesperrt</ToneBadge>) },
                {
                  key: "act",
                  header: <span className="sr-only">Aktionen</span>,
                  align: "right",
                  cell: (u) =>
                    admin && u.id !== me.userId ? (
                      <span className="flex justify-end gap-1">
                        <UserDialog
                          user={u}
                          trigger={
                            <Button variant="ghost" size="sm">
                              Rollen
                            </Button>
                          }
                        />
                        <Button variant="outline" size="sm" onClick={() => toggle.mutate(u)} disabled={toggle.isPending}>
                          {u.isActive ? "Sperren" : "Entsperren"}
                        </Button>
                      </span>
                    ) : null,
                },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

export default function StaffUsersPage() {
  return (
    <>
      <PageHeader title="Mitarbeitende" description="Innendienst, Außendienst und Admins. Rollen bestimmen, was jemand sehen und ändern darf." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
