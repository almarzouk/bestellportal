export interface Address {
  id: string;
  type: "billing" | "shipping";
  label: string;
  recipient: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  isDefault: boolean;
  deliveryNotes: string | null;
}

export interface Packaging {
  unitName: string;
  quantityPerUnit: number;
  minOrderQuantity: number;
}

export interface Price {
  unitPriceCents: number;
  basePriceCents: number;
  source: "contract" | "customer" | "tier" | "list" | "promotion";
  label: string;
  tiers: { minQuantity: number; priceCents: number }[];
  nextTier: { minQuantity: number; priceCents: number } | null;
}

export interface ProductListItem {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  isActive: boolean;
  categoryId: string;
  categoryName: string;
  vatRate: number;
  image: { url: string; alt: string | null } | null;
  variantCount: number;
  defaultVariant: { id: string; sku: string; baseUnit: string; unitName: string | null; quantityPerUnit: number | null; minOrderQuantity: number | null } | null;
  fromPrice: Pick<Price, "unitPriceCents" | "basePriceCents" | "source" | "label"> | null;
  available: number;
}

export interface Variant {
  id: string;
  sku: string;
  name: string;
  ean: string | null;
  baseUnit: string;
  weightGrams: number | null;
  isActive: boolean;
  packaging: Packaging | null;
  stock: { onHand: number; available: number; restockDate: string | null } | null;
  attributes: { code: string; name: string; value: string; unit: string | null }[];
  price: Price | null;
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  description: string | null;
  vatRate: number;
  category: { id: string; slug: string; name: string };
  breadcrumb: { id: string; slug: string; name: string }[];
  media: { id: string; kind: "image" | "datasheet"; url: string; alt: string | null }[];
  related: { id: string; slug: string; name: string; type: "alternative" | "accessory"; image?: string | null }[];
  variants: Variant[];
}

export interface Category {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  productCount: number;
  children?: Category[];
}

export interface CartItem {
  id: string;
  variantId: string;
  sku: string;
  name: string;
  productSlug: string;
  image: string | null;
  baseUnit: string;
  quantity: number;
  packaging: Packaging | null;
  available: number;
  vatRate: number;
  unitPriceCents: number | null;
  basePriceCents: number | null;
  priceSource: Price["source"] | null;
  priceLabel: string | null;
  lineNetCents: number;
  nextTier: { minQuantity: number; priceCents: number } | null;
  warnings: string[];
}

export interface Cart {
  id: string;
  companyId: string;
  onBehalfOfUserId: string | null;
  items: CartItem[];
  netCents: number;
  vatCents: number;
  grossCents: number;
  breakdown: { rate: number; netCents: number; vatCents: number }[];
  itemCount: number;
  company?: { id: string; name: string; customerNumber: string } | null;
  onBehalfOf?: { id: string; name: string } | null;
}

export interface OrderListItem {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  netCents: number;
  grossCents: number;
  customerReference: string | null;
  requestedDeliveryDate: string | null;
  paymentMethod: "invoice" | "prepayment";
  companyId: string;
  companyName: string;
  placedBy: string;
  byRep: boolean;
  itemCount: number;
}

export interface OrderItem {
  id: string;
  position: number;
  variantId: string;
  sku: string;
  name: string;
  quantity: number;
  shippedQuantity: number;
  unitPriceCents: number;
  priceSource: string;
  vatRate: number;
  lineNetCents: number;
}

export interface OrderDetail {
  id: string;
  orderNumber: string;
  companyId: string;
  status: string;
  paymentMethod: "invoice" | "prepayment";
  customerReference: string | null;
  requestedDeliveryDate: string | null;
  note: string | null;
  netCents: number;
  vatCents: number;
  grossCents: number;
  agbAcceptedAt: string | null;
  erpReference: string | null;
  exportedAt: string | null;
  createdAt: string;
  shippingAddress: AddressSnap;
  billingAddress: AddressSnap;
  company: { name: string; customerNumber: string } | null;
  costCenter: { id: string; code: string; name: string } | null;
  placedBy: { name: string; email: string } | null;
  items: OrderItem[];
  history: { id: string; fromStatus: string | null; toStatus: string; comment: string | null; createdAt: string; actorName: string | null }[];
  approval: { id: string; status: string; reasons: string[]; requestedById: string; decidedAt: string | null; comment: string | null } | null;
  vatBreakdown: { rate: number; netCents: number; vatCents: number }[];
  shipments: {
    id: string;
    shipmentNumber: string;
    carrier: string;
    trackingNumber: string | null;
    status: string;
    shippedAt: string;
    deliveredAt: string | null;
    items?: { orderItemId: string; quantity: number }[];
  }[];
  invoices: { id: string; invoiceNumber: string; status: string; grossCents: number; issueDate: string; dueDate: string }[];
  canCancel: boolean;
}

export interface CreditAccount {
  limitCents: number;
  usedCents: number;
  availableCents: number;
  utilization: number;
  openInvoicesCents: number;
  overdueCents: number;
  openInvoiceCount: number;
  overdueInvoiceCount: number;
  paymentTerm: { label: string; netDays: number; discountPercent: number; discountDays: number } | null;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface CostCenter {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  month?: string;
  budgetCents?: number | null;
  spentCents?: number;
}

export interface AddressSnap {
  label?: string;
  recipient: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
}
