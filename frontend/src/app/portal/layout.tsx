"use client";

import { Menu, Search, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Brand, LegalLinks } from "@/components/app/brand";
import { LoadingState } from "@/components/app/states";
import { NotificationBell, UserMenu } from "@/components/app/user-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { money } from "@/lib/format";
import { useCart } from "@/lib/queries";
import { hasRole, SessionGate, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

function useNav() {
  const me = useSession();
  const items = [
    { href: "/portal", label: "Übersicht", exact: true },
    { href: "/portal/katalog", label: "Katalog" },
    { href: "/portal/schnellbestellung", label: "Schnellbestellung" },
    { href: "/portal/bestellungen", label: "Bestellungen" },
    { href: "/portal/bestelllisten", label: "Bestelllisten" },
    { href: "/portal/angebote", label: "Angebote" },
    { href: "/portal/rechnungen", label: "Rechnungen" },
    { href: "/portal/retouren", label: "Retouren" },
  ];
  if (hasRole(me, "approver", "customer_admin")) items.splice(4, 0, { href: "/portal/freigaben", label: "Freigaben" });
  if (hasRole(me, "customer_admin")) items.push({ href: "/portal/firma", label: "Firma" });
  return items;
}

function NavLinks({ vertical, onNavigate }: { vertical?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const items = useNav();
  return (
    <nav aria-label="Hauptnavigation" className={cn(vertical ? "flex flex-col gap-1" : "flex items-center gap-1 overflow-x-auto scrollbar-thin")}>
      {items.map((i) => {
        const active = i.exact ? pathname === i.href : pathname.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors",
              active ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

function CartButton() {
  const cart = useCart();
  const count = cart.data?.itemCount ?? 0;
  return (
    <Link
      href="/portal/warenkorb"
      className="relative flex items-center gap-2 rounded-xl bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
      aria-label={`Warenkorb, ${count} Positionen`}
    >
      <ShoppingCart className="size-4" aria-hidden />
      <span className="hidden tabular sm:inline">{count > 0 ? money(cart.data?.netCents) : "Warenkorb"}</span>
      {count > 0 && (
        <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-promo px-1 text-[11px] font-semibold text-white ring-2 ring-card">
          {count}
        </span>
      )}
    </Link>
  );
}

function HeaderSearch({ className }: { className?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(`/portal/katalog${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Artikel, Marke oder Artikelnummer suchen" className="bg-muted/60 pl-9" aria-label="Katalog durchsuchen" type="search" />
    </form>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const me = useSession();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-[var(--banner-h)] z-30 border-b bg-card/95 backdrop-blur no-print">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Menü öffnen">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72">
              <SheetHeader>
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <Brand href="/portal" />
              </SheetHeader>
              <div className="px-4">
                <p className="mb-3 truncate text-xs text-muted-foreground">
                  {me.companyName} · {me.customerNumber}
                </p>
                <NavLinks vertical onNavigate={() => setOpen(false)} />
              </div>
            </SheetContent>
          </Sheet>
          <Brand href="/portal" />
          <div className="ml-4 hidden max-w-sm min-w-0 text-xs xl:block">
            <span className="block truncate font-medium">{me.companyName}</span>
            <span className="block text-muted-foreground">Kundennr. {me.customerNumber}</span>
          </div>
          <HeaderSearch className="mx-auto hidden w-full max-w-md md:block" />
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <NotificationBell />
            <UserMenu profileHref="/portal/profil" />
            <CartButton />
          </div>
        </div>
        <div className="mx-auto hidden max-w-7xl px-3 pb-2 lg:block">
          <NavLinks />
        </div>
        <div className="px-4 pb-3 md:hidden">
          <HeaderSearch />
        </div>
      </header>
      <main id="inhalt" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:py-8">
        {children}
      </main>
      <footer className="border-t bg-card no-print">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">Alle Preise netto zzgl. USt. · Lieferung durch Nordgroß Gastrobedarf (fiktiv)</p>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate area="customer" fallback={<div className="mx-auto max-w-5xl p-10"><LoadingState /></div>}>
      <Shell>{children}</Shell>
    </SessionGate>
  );
}
