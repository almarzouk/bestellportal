"use client";

import { Bell, CheckCheck, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/labels";
import { qk, useNotifications } from "@/lib/queries";
import { useLogout, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export function UserMenu({ profileHref, dark }: { profileHref: string; dark?: boolean }) {
  const me = useSession();
  const logout = useLogout();
  const initials = me.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn("flex items-center gap-2 rounded-xl px-1.5 py-1 text-left", dark ? "hover:bg-sidebar-active" : "hover:bg-accent")}
          aria-label={`Benutzermenü ${me.name}`}
        >
          <span className="grid size-8 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials}</span>
          <span className="hidden leading-tight lg:block">
            <span className={cn("block max-w-40 truncate text-sm font-medium", dark && "text-white")}>{me.name}</span>
            <span className={cn("block max-w-40 truncate text-xs", dark ? "text-sidebar-muted" : "text-muted-foreground")}>
              {me.roles.map((r) => ROLE_LABEL[r]).join(", ")}
            </span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate">{me.name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{me.email}</span>
          {me.companyName && <span className="block truncate text-xs font-normal text-muted-foreground">{me.companyName} · {me.customerNumber}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={profileHref}>
            <UserRound /> Mein Profil
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => logout()}>
          <LogOut /> Abmelden
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NotificationBell({ dark }: { dark?: boolean }) {
  const n = useNotifications();
  const qc = useQueryClient();
  const router = useRouter();
  const unread = n.data?.unread ?? n.data?.items.filter((i) => !i.readAt).length ?? 0;
  const items = n.data?.items.slice(0, 8) ?? [];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("relative", dark && "text-sidebar-foreground hover:bg-sidebar-active")} aria-label={`Benachrichtigungen, ${unread} ungelesen`}>
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1.5 right-1.5 grid min-w-4 place-items-center rounded-full bg-promo px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-semibold">Benachrichtigungen</p>
          {unread > 0 && (
            <button
              type="button"
              className="flex items-center gap-1 text-xs text-primary hover:underline"
              onClick={async () => {
                await api("/me/notifications/read-all", { method: "POST" }).catch(() => undefined);
                qc.invalidateQueries({ queryKey: qk.notifications });
              }}
            >
              <CheckCheck className="size-3.5" aria-hidden /> Alle gelesen
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Keine Benachrichtigungen</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto scrollbar-thin">
            {items.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  className="flex w-full gap-3 px-4 py-3 text-left hover:bg-accent"
                  onClick={async () => {
                    if (!i.readAt) api(`/me/notifications/${i.id}/read`, { method: "POST" }).catch(() => undefined);
                    qc.invalidateQueries({ queryKey: qk.notifications });
                    if (i.link) router.push(i.link);
                  }}
                >
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", i.readAt ? "bg-transparent" : "bg-primary")} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{i.title}</span>
                    {i.body && <span className="block truncate text-xs text-muted-foreground">{i.body}</span>}
                    <span className="block text-xs text-muted-foreground">{relative(i.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
