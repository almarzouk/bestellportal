export const ORDER_STATUSES = [
  'pending_approval',
  'rejected',
  'credit_hold',
  'awaiting_prepayment',
  'submitted',
  'confirmed',
  'partially_shipped',
  'shipped',
  'completed',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Erlaubte Übergänge – alles andere wird abgewiesen. */
export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_approval: ['submitted', 'credit_hold', 'awaiting_prepayment', 'rejected', 'cancelled'],
  credit_hold: ['submitted', 'awaiting_prepayment', 'cancelled'],
  awaiting_prepayment: ['submitted', 'cancelled'],
  submitted: ['confirmed', 'cancelled'],
  confirmed: ['partially_shipped', 'shipped', 'cancelled'],
  partially_shipped: ['partially_shipped', 'shipped'],
  shipped: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => TRANSITIONS[from].includes(to);

export class InvalidTransitionError extends Error {
  constructor(
    public from: OrderStatus,
    public to: OrderStatus,
  ) {
    super(`Statuswechsel von ${from} nach ${to} ist nicht erlaubt.`);
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus) {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** Status, in denen die Bestellung den Kreditrahmen belastet */
export const CREDIT_RELEVANT: readonly OrderStatus[] = ['submitted', 'confirmed', 'partially_shipped'];

export const CANCELLABLE_BY_CUSTOMER: readonly OrderStatus[] = [
  'pending_approval',
  'credit_hold',
  'awaiting_prepayment',
  'submitted',
];
