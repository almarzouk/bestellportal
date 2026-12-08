import { Brand, LegalLinks } from "@/components/app/brand";
import { PublicHeaderActions } from "@/components/app/public-header-actions";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Brand href="/" />
          <PublicHeaderActions />
        </div>
      </header>
      <main id="inhalt" className="flex-1">
        {children}
      </main>
      <footer className="border-t bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">© 2026 Nordgroß Gastrobedarf GmbH (fiktives Unternehmen) · Preise netto zzgl. USt.</p>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
