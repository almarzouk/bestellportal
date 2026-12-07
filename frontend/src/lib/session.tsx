"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect } from "react";
import { api, ApiError } from "./api";

export type Role = "buyer" | "approver" | "customer_admin" | "inside_sales" | "field_sales" | "admin";

export interface Me {
  userId: string;
  kind: "customer" | "staff";
  email: string;
  name: string;
  roles: Role[];
  companyId: string | null;
  companyName?: string;
  customerNumber?: string;
  isDemo: boolean;
  locale: string;
  firstName: string;
  lastName: string;
  phone: string | null;
}

export const meQueryKey = ["auth", "me"];

export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: () => api<Me>("/auth/me"),
    retry: (n, e) => !(e instanceof ApiError && e.status === 401) && n < 2,
    staleTime: 60_000,
  });
}

const SessionCtx = createContext<Me | null>(null);

export function useSession() {
  const me = useContext(SessionCtx);
  if (!me) throw new Error("useSession außerhalb einer angemeldeten Ansicht");
  return me;
}

export const hasRole = (me: Me, ...roles: Role[]) => roles.some((r) => me.roles.includes(r));

/** Startseite je nach Rolle */
export function homeFor(me: Me) {
  if (me.kind === "customer") return "/portal";
  if (me.roles.includes("admin") || me.roles.includes("inside_sales")) return "/intern";
  return "/aussendienst";
}

/** Schützt einen Bereich: ohne Anmeldung → Login; falsche Art → eigene Startseite. */
export function SessionGate({
  area,
  children,
  fallback,
}: {
  area: "customer" | "staff" | "field";
  children: React.ReactNode;
  fallback: React.ReactNode;
}) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const unauthorized = me.error instanceof ApiError && me.error.status === 401;
  const allowed =
    me.data &&
    (area === "customer"
      ? me.data.kind === "customer"
      : area === "staff"
        ? hasRole(me.data, "admin", "inside_sales")
        : hasRole(me.data, "field_sales", "admin"));

  useEffect(() => {
    if (unauthorized) router.replace(`/login?weiter=${encodeURIComponent(pathname)}`);
    else if (me.data && !allowed) router.replace(homeFor(me.data));
  }, [unauthorized, me.data, allowed, router, pathname]);

  if (!me.data || !allowed) return <>{fallback}</>;
  return <SessionCtx.Provider value={me.data}>{children}</SessionCtx.Provider>;
}

export function useLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  return async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    qc.clear();
    router.replace("/login");
  };
}
