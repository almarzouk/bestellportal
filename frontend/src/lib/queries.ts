"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { Cart, CreditAccount, Notification } from "./types";

export const qk = {
  cart: ["cart"] as const,
  notifications: ["me", "notifications"] as const,
  credit: ["credit-account"] as const,
};

export const useCart = (enabled = true) => useQuery({ queryKey: qk.cart, queryFn: () => api<Cart>("/cart"), enabled });

export const useNotifications = () =>
  useQuery({
    queryKey: qk.notifications,
    queryFn: () => api<{ items: Notification[]; unread?: number }>("/me/notifications"),
    refetchInterval: 60_000,
  });

export const useCredit = () => useQuery({ queryKey: qk.credit, queryFn: () => api<CreditAccount>("/credit-account") });
