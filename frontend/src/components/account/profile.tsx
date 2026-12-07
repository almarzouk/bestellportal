"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Download, KeyRound, ShieldAlert, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { errorMessage, Field, SubmitButton } from "@/components/app/form";
import { KeyValues, PageHeader, Panel, ToneBadge } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, fileUrl } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/labels";
import { meQueryKey, useSession } from "@/lib/session";

const profileSchema = z.object({
  firstName: z.string().trim().min(1, "Bitte den Vornamen angeben.").max(80),
  lastName: z.string().trim().min(1, "Bitte den Nachnamen angeben.").max(80),
  phone: z.string().trim().max(40),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Bitte das aktuelle Passwort eingeben."),
    newPassword: z.string().min(10, "Mindestens 10 Zeichen.").max(200),
    repeat: z.string(),
  })
  .refine((v) => v.newPassword === v.repeat, { message: "Die Passwörter stimmen nicht überein.", path: ["repeat"] })
  .refine((v) => v.newPassword !== v.currentPassword, { message: "Das neue Passwort muss sich vom alten unterscheiden.", path: ["newPassword"] });

export function ProfilePage() {
  const me = useSession();
  const qc = useQueryClient();
  const profile = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { firstName: me.firstName, lastName: me.lastName, phone: me.phone ?? "" },
  });
  const pw = useForm<z.infer<typeof passwordSchema>>({ resolver: zodResolver(passwordSchema), defaultValues: { currentPassword: "", newPassword: "", repeat: "" } });

  return (
    <>
      <PageHeader title="Mein Profil" description="Persönliche Angaben, Passwort und Ihre Rechte nach DSGVO." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Persönliche Angaben" actions={<UserRound className="size-5 text-muted-foreground" aria-hidden />}>
          <form
            className="space-y-4"
            noValidate
            onSubmit={profile.handleSubmit(async (v) => {
              try {
                await api("/me", { method: "PATCH", body: { firstName: v.firstName, lastName: v.lastName, phone: v.phone || null } });
                await qc.invalidateQueries({ queryKey: meQueryKey });
                toast.success("Profil gespeichert.");
              } catch (e) {
                toast.error(errorMessage(e));
              }
            })}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Vorname" htmlFor="firstName" required error={profile.formState.errors.firstName?.message}>
                <Input id="firstName" autoComplete="given-name" {...profile.register("firstName")} />
              </Field>
              <Field label="Nachname" htmlFor="lastName" required error={profile.formState.errors.lastName?.message}>
                <Input id="lastName" autoComplete="family-name" {...profile.register("lastName")} />
              </Field>
            </div>
            <Field label="Telefon" htmlFor="phone" error={profile.formState.errors.phone?.message}>
              <Input id="phone" type="tel" autoComplete="tel" {...profile.register("phone")} />
            </Field>
            <KeyValues
              items={[
                ["E-Mail", me.email],
                ["Rolle", me.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ")],
                ...(me.companyName ? ([["Unternehmen", `${me.companyName} (${me.customerNumber})`]] as [React.ReactNode, React.ReactNode][]) : []),
              ]}
            />
            <SubmitButton pending={profile.formState.isSubmitting}>Speichern</SubmitButton>
          </form>
        </Panel>

        <Panel title="Passwort ändern" description="Alle anderen Sitzungen werden danach abgemeldet." actions={<KeyRound className="size-5 text-muted-foreground" aria-hidden />}>
          <form
            className="space-y-4"
            noValidate
            onSubmit={pw.handleSubmit(async (v) => {
              try {
                await api("/me/password", { method: "POST", body: { currentPassword: v.currentPassword, newPassword: v.newPassword } });
                pw.reset();
                toast.success("Passwort geändert. Andere Sitzungen wurden beendet.");
              } catch (e) {
                toast.error(errorMessage(e));
              }
            })}
          >
            <Field label="Aktuelles Passwort" htmlFor="currentPassword" required error={pw.formState.errors.currentPassword?.message}>
              <Input id="currentPassword" type="password" autoComplete="current-password" {...pw.register("currentPassword")} />
            </Field>
            <Field label="Neues Passwort" htmlFor="newPassword" required hint="Mindestens 10 Zeichen" error={pw.formState.errors.newPassword?.message}>
              <Input id="newPassword" type="password" autoComplete="new-password" {...pw.register("newPassword")} />
            </Field>
            <Field label="Neues Passwort wiederholen" htmlFor="repeat" required error={pw.formState.errors.repeat?.message}>
              <Input id="repeat" type="password" autoComplete="new-password" {...pw.register("repeat")} />
            </Field>
            <SubmitButton pending={pw.formState.isSubmitting}>Passwort ändern</SubmitButton>
          </form>
        </Panel>

        <Panel title="Meine Daten (DSGVO)" className="lg:col-span-2" actions={<ShieldAlert className="size-5 text-muted-foreground" aria-hidden />}>
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h3 className="font-medium">Auskunft (Art. 15)</h3>
              <p className="mt-1 text-sm text-muted-foreground">Alle zu Ihrer Person gespeicherten Daten als maschinenlesbare JSON-Datei.</p>
              <Button asChild variant="outline" className="mt-3">
                <a href={fileUrl("/me/data-export")} download="meine-daten.json">
                  <Download /> Daten herunterladen
                </a>
              </Button>
            </div>
            <div>
              <h3 className="font-medium">Konto löschen (Art. 17)</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Ihr Zugang wird gesperrt und Ihre Personendaten pseudonymisiert. Rechnungen und Bestellungen bleiben wegen gesetzlicher Aufbewahrungspflichten (HGB, AO) erhalten.
              </p>
              <EraseDialog />
            </div>
          </div>
        </Panel>
      </div>
      {me.isDemo && (
        <p className="mt-6">
          <ToneBadge tone="warning">Im Demo-Konto werden Änderungen nicht gespeichert.</ToneBadge>
        </p>
      )}
    </>
  );
}

function EraseDialog() {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="mt-3 border-destructive/40 text-destructive hover:bg-destructive-soft">
          Konto löschen …
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Konto endgültig löschen?</DialogTitle>
          <DialogDescription>Dieser Schritt kann nicht rückgängig gemacht werden. Geben Sie zur Bestätigung Ihr Passwort und das Wort LÖSCHEN ein.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            setPending(true);
            try {
              await api("/me/erase", { method: "POST", body: { password, confirm } });
              qc.clear();
              router.replace("/login");
            } catch (err) {
              setError(errorMessage(err));
              setPending(false);
            }
          }}
        >
          <Field label="Passwort" htmlFor="erase-pw" required>
            <Input id="erase-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="Bestätigung" htmlFor="erase-confirm" required hint="Bitte LÖSCHEN eingeben">
            <Input id="erase-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton variant="destructive" pending={pending} disabled={!password || confirm !== "LÖSCHEN"}>
              Endgültig löschen
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
