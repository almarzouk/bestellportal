import { pgEnum } from 'drizzle-orm/pg-core';

export const userKind = pgEnum('user_kind', ['customer', 'staff']);
/** Rollen beim Kunden: Einkäufer, Freigeber, Kundenadmin */
export const companyRole = pgEnum('company_role', ['buyer', 'approver', 'admin']);
/** Interne Rollen: Innendienst, Außendienst, Admin */
export const staffRole = pgEnum('staff_role', ['inside_sales', 'field_sales', 'admin']);
export const companyStatus = pgEnum('company_status', ['pending', 'active', 'blocked']);
export const orderStatus = pgEnum('order_status', [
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
]);
export const paymentMethod = pgEnum('payment_method', ['invoice', 'prepayment']);
export const approvalStatus = pgEnum('approval_status', ['pending', 'approved', 'rejected']);
export const quoteRequestStatus = pgEnum('quote_request_status', ['open', 'answered', 'closed']);
export const quoteStatus = pgEnum('quote_status', ['sent', 'accepted', 'declined', 'expired']);
export const shipmentStatus = pgEnum('shipment_status', ['prepared', 'shipped', 'delivered']);
export const invoiceStatus = pgEnum('invoice_status', ['open', 'paid', 'cancelled']);
export const returnStatus = pgEnum('return_status', ['requested', 'approved', 'rejected', 'credited']);
export const returnReason = pgEnum('return_reason', [
  'damaged',
  'wrong_item',
  'defective',
  'not_needed',
  'other',
]);
export const addressType = pgEnum('address_type', ['billing', 'shipping']);
export const relationType = pgEnum('relation_type', ['alternative', 'accessory']);
export const importStatus = pgEnum('import_status', ['queued', 'running', 'done', 'failed']);
export const importKind = pgEnum('import_kind', ['products', 'prices', 'stock']);
export const deliveryStatus = pgEnum('delivery_status', ['pending', 'success', 'failed']);
export const creditTxType = pgEnum('credit_tx_type', [
  'order',
  'invoice',
  'payment',
  'credit_note',
  'release',
  'adjustment',
]);
export const backorderStatus = pgEnum('backorder_status', ['open', 'fulfilled', 'cancelled']);
