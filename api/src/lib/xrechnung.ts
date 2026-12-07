import { SELLER } from '../config/seller.js';
import { totals } from './money.js';

/**
 * E-Rechnung im Format XRechnung 3.0 (UBL 2.1 Invoice / CreditNote).
 * Deckt die Pflichtfelder für B2B-Rechnungen im Inland ab (BT-1 … BT-115).
 */
export interface EInvoiceInput {
  type: 'invoice' | 'credit-note';
  number: string;
  issueDate: string;
  dueDate?: string;
  buyerReference: string;
  orderReference?: string | null;
  precedingInvoice?: string | null;
  buyer: {
    name: string;
    vatId: string;
    street: string;
    postalCode: string;
    city: string;
    country: string;
    email: string;
  };
  paymentTermsText: string;
  lines: {
    id: string;
    sku: string;
    name: string;
    quantity: number;
    unitPriceCents: number;
    vatRate: number;
  }[];
}

const esc = (v: string) =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const amt = (cents: number) => (cents / 100).toFixed(2);

export function buildXRechnung(i: EInvoiceInput): string {
  const isCredit = i.type === 'credit-note';
  const root = isCredit ? 'CreditNote' : 'Invoice';
  const lineTag = isCredit ? 'CreditNoteLine' : 'InvoiceLine';
  const qtyTag = isCredit ? 'CreditedQuantity' : 'InvoicedQuantity';
  const sum = totals(
    i.lines.map((l) => ({ lineNetCents: l.unitPriceCents * l.quantity, vatRate: l.vatRate })),
  );
  const ns = isCredit
    ? 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'
    : 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';

  const party = (
    p: {
      name: string;
      vatId: string;
      street: string;
      postalCode: string;
      city: string;
      country: string;
      email: string;
    },
    seller: boolean,
  ) => `
      <cac:Party>
        <cbc:EndpointID schemeID="EM">${esc(p.email)}</cbc:EndpointID>
        <cac:PostalAddress>
          <cbc:StreetName>${esc(p.street)}</cbc:StreetName>
          <cbc:CityName>${esc(p.city)}</cbc:CityName>
          <cbc:PostalZone>${esc(p.postalCode)}</cbc:PostalZone>
          <cac:Country><cbc:IdentificationCode>${esc(p.country)}</cbc:IdentificationCode></cac:Country>
        </cac:PostalAddress>
        <cac:PartyTaxScheme>
          <cbc:CompanyID>${esc(p.vatId)}</cbc:CompanyID>
          <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
        </cac:PartyTaxScheme>
        <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity>${
          seller
            ? `
        <cac:Contact>
          <cbc:Name>Innendienst</cbc:Name>
          <cbc:Telephone>${esc(SELLER.phone)}</cbc:Telephone>
          <cbc:ElectronicMail>${esc(SELLER.email)}</cbc:ElectronicMail>
        </cac:Contact>`
            : ''
        }
      </cac:Party>`;

  const lines = i.lines
    .map(
      (l, idx) => `
  <cac:${lineTag}>
    <cbc:ID>${idx + 1}</cbc:ID>
    <cbc:${qtyTag} unitCode="H87">${l.quantity}</cbc:${qtyTag}>
    <cbc:LineExtensionAmount currencyID="EUR">${amt(l.unitPriceCents * l.quantity)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc(l.name)}</cbc:Name>
      <cac:SellersItemIdentification><cbc:ID>${esc(l.sku)}</cbc:ID></cac:SellersItemIdentification>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>${l.vatRate}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">${amt(l.unitPriceCents)}</cbc:PriceAmount></cac:Price>
  </cac:${lineTag}>`,
    )
    .join('');

  const taxSubtotals = sum.breakdown
    .map(
      (b) => `
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">${amt(b.netCents)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">${amt(b.vatCents)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>${b.rate}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`,
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<ubl:${root} xmlns:ubl="${ns}"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${esc(i.number)}</cbc:ID>
  <cbc:IssueDate>${i.issueDate}</cbc:IssueDate>${!isCredit && i.dueDate ? `\n  <cbc:DueDate>${i.dueDate}</cbc:DueDate>` : ''}
  <cbc:${isCredit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'}>${isCredit ? '381' : '380'}</cbc:${isCredit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'}>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>${esc(i.buyerReference)}</cbc:BuyerReference>${
    i.orderReference
      ? `\n  <cac:OrderReference><cbc:ID>${esc(i.orderReference)}</cbc:ID></cac:OrderReference>`
      : ''
  }${
    i.precedingInvoice
      ? `\n  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(i.precedingInvoice)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>`
      : ''
  }
  <cac:AccountingSupplierParty>${party(
    {
      name: SELLER.name,
      vatId: SELLER.vatId,
      street: SELLER.street,
      postalCode: SELLER.postalCode,
      city: SELLER.city,
      country: SELLER.country,
      email: SELLER.email,
    },
    true,
  )}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>${party(i.buyer, false)}
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount>
      <cbc:ID>${SELLER.iban}</cbc:ID>
      <cbc:Name>${esc(SELLER.name)}</cbc:Name>
      <cac:FinancialInstitutionBranch><cbc:ID>${SELLER.bic}</cbc:ID></cac:FinancialInstitutionBranch>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:PaymentTerms><cbc:Note>${esc(i.paymentTermsText)}</cbc:Note></cac:PaymentTerms>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">${amt(sum.vatCents)}</cbc:TaxAmount>${taxSubtotals}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">${amt(sum.netCents)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">${amt(sum.netCents)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">${amt(sum.grossCents)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">${amt(sum.grossCents)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lines}
</ubl:${root}>
`;
}
