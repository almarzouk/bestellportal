"use client";

import { Building2, ClipboardPen, FileSignature, LayoutDashboard, NotebookPen, ShoppingBag } from "lucide-react";
import { StaffShell, type NavItem } from "@/components/app/staff-shell";
import { LoadingState } from "@/components/app/states";
import { SessionGate } from "@/lib/session";

const items: NavItem[] = [
  { href: "/aussendienst", label: "Übersicht", icon: LayoutDashboard, exact: true },
  { href: "/aussendienst/kunden", label: "Meine Kunden", icon: Building2, group: "Unterwegs" },
  { href: "/aussendienst/besuche", label: "Besuchsberichte", icon: NotebookPen, group: "Unterwegs" },
  { href: "/aussendienst/bestellen", label: "Bestellung erfassen", icon: ClipboardPen, group: "Unterwegs" },
  { href: "/aussendienst/bestellungen", label: "Bestellungen", icon: ShoppingBag, group: "Vertrieb" },
  { href: "/aussendienst/angebote", label: "Angebote", icon: FileSignature, group: "Vertrieb" },
];

export default function FieldLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate area="field" fallback={<div className="mx-auto max-w-5xl p-10"><LoadingState /></div>}>
      <StaffShell title="Außendienst" home="/aussendienst" items={items} profileHref="/aussendienst/profil">
        {children}
      </StaffShell>
    </SessionGate>
  );
}
