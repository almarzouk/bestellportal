import PDFDocument from 'pdfkit';
import { SELLER } from '../config/seller.js';
import { formatDateDe } from './dates.js';
import { formatEur, totals } from './money.js';

export interface PdfLine {
  sku: string;
  name: string;
  quantity: number;
  unitPriceCents?: number;
  vatRate?: number;
}

export interface PdfDoc {
  title: string;
  number: string;
  date: string;
  recipient: Record<string, string>;
  meta: [string, string][];
  lines: PdfLine[];
  /** ohne Preise (Lieferschein) */
  withoutPrices?: boolean;
  footerNote?: string;
}

const C = { ink: '#111827', muted: '#6b7280', line: '#e5e7eb', brand: '#0f766e' };

/** Erzeugt ein schlichtes, normgerechtes A4-Dokument (DIN-5008-ähnliches Layout). */
export function renderPdf(doc: PdfDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      margin: 56,
      bufferPages: true,
      info: { Title: doc.title + ' ' + doc.number, Author: SELLER.name },
    });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    pdf.fillColor(C.brand).font('Helvetica-Bold').fontSize(16).text('Nordgroß', 56, 50, { continued: true });
    pdf.fillColor(C.ink).font('Helvetica').text(' Gastrobedarf');
    pdf
      .fontSize(8)
      .fillColor(C.muted)
      .text(SELLER.street + ' · ' + SELLER.postalCode + ' ' + SELLER.city, 56, 72);

    pdf
      .fontSize(7)
      .fillColor(C.muted)
      .text(SELLER.name + ' · ' + SELLER.street + ' · ' + SELLER.postalCode + ' ' + SELLER.city, 56, 130);
    pdf.fontSize(10).fillColor(C.ink);
    const r = doc.recipient;
    pdf.text(
      [r.recipient, r.street, (r.postalCode ?? '') + ' ' + (r.city ?? '')].filter(Boolean).join('\n'),
      56,
      142,
    );

    let y = 130;
    for (const [k, v] of [['Datum', formatDateDe(doc.date)] as [string, string], ...doc.meta]) {
      pdf.fontSize(8).fillColor(C.muted).text(k, 360, y, { width: 90 });
      pdf.fontSize(9).fillColor(C.ink).text(v, 450, y, { width: 100, align: 'right' });
      y += 14;
    }

    pdf
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor(C.ink)
      .text(doc.title + ' ' + doc.number, 56, 250);
    pdf.font('Helvetica');

    const cols = doc.withoutPrices
      ? [
          { h: 'Pos.', w: 30 },
          { h: 'Artikel', w: 90 },
          { h: 'Bezeichnung', w: 300 },
          { h: 'Menge', w: 63, align: 'right' as const },
        ]
      : [
          { h: 'Pos.', w: 28 },
          { h: 'Artikel', w: 80 },
          { h: 'Bezeichnung', w: 180 },
          { h: 'Menge', w: 45, align: 'right' as const },
          { h: 'Einzelpreis', w: 70, align: 'right' as const },
          { h: 'Gesamt', w: 80, align: 'right' as const },
        ];
    y = 285;
    const header = () => {
      let x = 56;
      pdf.fontSize(8).fillColor(C.muted);
      for (const c of cols) {
        pdf.text(c.h, x, y, { width: c.w, align: c.align ?? 'left' });
        x += c.w;
      }
      y += 14;
      pdf.moveTo(56, y).lineTo(539, y).strokeColor(C.line).stroke();
      y += 6;
    };
    header();
    doc.lines.forEach((l, i) => {
      if (y > 720) {
        pdf.addPage();
        y = 60;
        header();
      }
      const vals = doc.withoutPrices
        ? [String(i + 1), l.sku, l.name, String(l.quantity)]
        : [
            String(i + 1),
            l.sku,
            l.name,
            String(l.quantity),
            formatEur(l.unitPriceCents ?? 0),
            formatEur((l.unitPriceCents ?? 0) * l.quantity),
          ];
      let x = 56;
      pdf.fontSize(9).fillColor(C.ink);
      const h = Math.max(...vals.map((v, j) => pdf.heightOfString(v, { width: cols[j]!.w - 4 })));
      vals.forEach((v, j) => {
        pdf.text(v, x, y, { width: cols[j]!.w - 4, align: cols[j]!.align ?? 'left' });
        x += cols[j]!.w;
      });
      y += h + 6;
    });

    if (!doc.withoutPrices) {
      const sum = totals(
        doc.lines.map((l) => ({
          lineNetCents: (l.unitPriceCents ?? 0) * l.quantity,
          vatRate: l.vatRate ?? 19,
        })),
      );
      y += 6;
      pdf.moveTo(330, y).lineTo(539, y).strokeColor(C.line).stroke();
      y += 8;
      const row = (k: string, v: string, bold = false) => {
        pdf
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .fillColor(C.ink);
        pdf.text(k, 330, y, { width: 130 });
        pdf.text(v, 460, y, { width: 79, align: 'right' });
        y += 14;
      };
      row('Summe netto', formatEur(sum.netCents));
      for (const b of sum.breakdown)
        row('USt. ' + b.rate + ' % auf ' + formatEur(b.netCents), formatEur(b.vatCents));
      row('Gesamtbetrag', formatEur(sum.grossCents), true);
      pdf.font('Helvetica');
    }
    if (doc.footerNote)
      pdf
        .fontSize(9)
        .fillColor(C.ink)
        .text(doc.footerNote, 56, y + 16, { width: 483 });

    const range = pdf.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      pdf.switchToPage(i);
      pdf.fontSize(7).fillColor(C.muted);
      pdf.text(
        SELLER.name +
          ' · ' +
          SELLER.register +
          ' · USt-IdNr. ' +
          SELLER.vatId +
          ' · ' +
          SELLER.bank +
          ' · IBAN ' +
          SELLER.iban,
        56,
        790,
        { width: 483, align: 'center' },
      );
      pdf.text('Demo-Umgebung – keine echten Daten', 56, 800, { width: 483, align: 'center' });
    }
    pdf.end();
  });
}
