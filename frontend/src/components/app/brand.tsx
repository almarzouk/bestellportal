import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0b6b62" />
      <path d="M8 22V10l8 7 8-7v12" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="24.5" r="1.8" fill="#f6c177" />
    </svg>
  );
}

export function Brand({ href = "/", light, compact }: { href?: string; light?: boolean; compact?: boolean }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-lg" aria-label="BestellPortal Startseite">
      <BrandMark />
      {!compact && (
        <span className="leading-tight">
          <span className={cn("block text-[15px] font-semibold tracking-tight", light ? "text-white" : "text-foreground")}>BestellPortal</span>
          <span className={cn("block text-[11px]", light ? "text-sidebar-muted" : "text-muted-foreground")}>Nordgroß Gastrobedarf</span>
        </span>
      )}
    </Link>
  );
}

export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)} aria-label="Rechtliches">
      <Link href="/impressum" className="hover:text-foreground">Impressum</Link>
      <Link href="/datenschutz" className="hover:text-foreground">Datenschutz</Link>
      <Link href="/agb" className="hover:text-foreground">AGB</Link>
    </nav>
  );
}
