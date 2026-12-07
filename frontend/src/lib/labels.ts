export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "primary" | "promo";

export const ORDER_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending_approval: { label: "Wartet auf Freigabe", tone: "warning" },
  rejected: { label: "Abgelehnt", tone: "danger" },
  credit_hold: { label: "Kreditprüfung", tone: "warning" },
  awaiting_prepayment: { label: "Wartet auf Vorkasse", tone: "warning" },
  submitted: { label: "Eingegangen", tone: "info" },
  confirmed: { label: "Bestätigt", tone: "primary" },
  partially_shipped: { label: "Teilweise versandt", tone: "info" },
  shipped: { label: "Versandt", tone: "success" },
  completed: { label: "Abgeschlossen", tone: "success" },
  cancelled: { label: "Storniert", tone: "neutral" },
};

export const APPROVAL_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Offen", tone: "warning" },
  approved: { label: "Freigegeben", tone: "success" },
  rejected: { label: "Abgelehnt", tone: "danger" },
};

export const INVOICE_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Offen", tone: "info" },
  paid: { label: "Bezahlt", tone: "success" },
  overdue: { label: "Überfällig", tone: "danger" },
  cancelled: { label: "Storniert", tone: "neutral" },
};

export const QUOTE_REQUEST_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Offen", tone: "warning" },
  answered: { label: "Beantwortet", tone: "info" },
  closed: { label: "Abgeschlossen", tone: "neutral" },
};

export const QUOTE_STATUS: Record<string, { label: string; tone: Tone }> = {
  sent: { label: "Gültig", tone: "info" },
  accepted: { label: "Angenommen", tone: "success" },
  declined: { label: "Abgelehnt", tone: "neutral" },
  expired: { label: "Abgelaufen", tone: "neutral" },
};

export const RETURN_STATUS: Record<string, { label: string; tone: Tone }> = {
  requested: { label: "In Prüfung", tone: "warning" },
  credited: { label: "Gutgeschrieben", tone: "success" },
  rejected: { label: "Abgelehnt", tone: "danger" },
};

export const RETURN_REASON: Record<string, string> = {
  damaged: "Transportschaden",
  wrong_item: "Falscher Artikel",
  defective: "Defekt",
  not_needed: "Nicht benötigt",
  other: "Sonstiges",
};

export const SHIPMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  shipped: { label: "Unterwegs", tone: "info" },
  delivered: { label: "Zugestellt", tone: "success" },
};

export const COMPANY_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Prüfung ausstehend", tone: "warning" },
  active: { label: "Aktiv", tone: "success" },
  blocked: { label: "Gesperrt", tone: "danger" },
};

export const COMPANY_ROLE: Record<string, string> = {
  buyer: "Einkäufer",
  approver: "Freigeber",
  admin: "Kundenadmin",
};

export const STAFF_ROLE: Record<string, string> = {
  admin: "Admin",
  inside_sales: "Innendienst",
  field_sales: "Außendienst",
};

export const ROLE_LABEL: Record<string, string> = {
  buyer: "Einkäufer",
  approver: "Freigeber",
  customer_admin: "Kundenadmin",
  inside_sales: "Innendienst",
  field_sales: "Außendienst",
  admin: "Admin",
};

export const PRICE_SOURCE: Record<string, string> = {
  contract: "Vertragspreis",
  customer: "Kundenpreis",
  tier: "Staffelpreis",
  list: "Listenpreis",
  promotion: "Aktion",
};

export const CREDIT_TX: Record<string, string> = {
  order: "Bestellung",
  payment: "Zahlung",
  credit_note: "Gutschrift",
  release: "Freigabe",
  adjustment: "Korrektur",
};

export const CARRIERS = ["DHL", "DPD", "GLS", "UPS", "Spedition", "Eigene Tour"] as const;
