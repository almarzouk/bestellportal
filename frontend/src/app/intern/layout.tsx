"use client";

import {
  BarChart3,
  ClipboardPen,
  Building2,
  FileSignature,
  History,
  LayoutDashboard,
  Package,
  PackageCheck,
  Plug,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
  Tags,
  UsersRound,
} from "lucide-react";
import { StaffShell, type NavItem } from "@/components/app/staff-shell";
import { LoadingState } from "@/components/app/states";
import { hasRole, SessionGate, useSession } from "@/lib/session";

function Shell({ children }: { children: React.ReactNode }) {
  const me = useSession();
  const admin = hasRole(me, "admin");
  const items: NavItem[] = [
    { href: "/intern", label: "Übersicht", icon: LayoutDashboard, exact: true },
    { href: "/intern/bestellungen", label: "Bestellungen", icon: ShoppingBag, group: "Vertrieb" },
    { href: "/intern/bestellen", label: "Bestellung erfassen", icon: ClipboardPen, group: "Vertrieb" },
    { href: "/intern/versand", label: "Versand", icon: PackageCheck, group: "Vertrieb" },
    { href: "/intern/kunden", label: "Kunden", icon: Building2, group: "Vertrieb" },
    { href: "/intern/angebote", label: "Angebote", icon: FileSignature, group: "Vertrieb" },
    { href: "/intern/retouren", label: "Retouren", icon: RotateCcw, group: "Vertrieb" },
    { href: "/intern/rechnungen", label: "Rechnungen", icon: ReceiptText, group: "Vertrieb" },
    { href: "/intern/katalog", label: "Katalog", icon: Package, group: "Sortiment" },
    { href: "/intern/preise", label: "Preise und Aktionen", icon: Tags, group: "Sortiment" },
    { href: "/intern/berichte", label: "Berichte", icon: BarChart3, group: "Auswertung" },
    { href: "/intern/benutzer", label: "Mitarbeitende", icon: UsersRound, group: "Verwaltung" },
    ...(admin
      ? [
          { href: "/intern/integration", label: "ERP und Schnittstellen", icon: Plug, group: "Verwaltung" },
          { href: "/intern/audit", label: "Prüfprotokoll", icon: History, group: "Verwaltung" },
        ]
      : []),
  ];
  return (
    <StaffShell title="Innendienst" home="/intern" items={items} profileHref="/intern/profil">
      {children}
    </StaffShell>
  );
}

export default function InternLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate area="staff" fallback={<div className="mx-auto max-w-5xl p-10"><LoadingState /></div>}>
      <Shell>{children}</Shell>
    </SessionGate>
  );
}
