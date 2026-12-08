"use client";

import { ArrowRight, LogIn } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { homeFor, useMe } from "@/lib/session";

/** Kopfzeile der öffentlichen Seiten: Anmelden oder – mit Sitzung – weiter zum eigenen Bereich. */
export function PublicHeaderActions() {
  const me = useMe();
  const pathname = usePathname();
  if (me.data) {
    return (
      <Link href={homeFor(me.data)} className={buttonVariants({ size: "sm" })}>
        Zu meinem Bereich <ArrowRight />
      </Link>
    );
  }
  if (pathname === "/login") return null;
  return (
    <Link href="/login" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <LogIn /> Anmelden
    </Link>
  );
}
