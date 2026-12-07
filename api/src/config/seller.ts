/**
 * Stammdaten des (fiktiven) Großhändlers für Belege. Alle Angaben sind erfunden
 * und dienen nur der Demonstration.
 */
export const SELLER = {
  name: 'Nordgroß Gastrobedarf GmbH',
  street: 'Großmarktweg 12',
  postalCode: '20539',
  city: 'Hamburg',
  country: 'DE',
  vatId: 'DE999999999',
  taxNumber: '00/000/00000',
  register: 'Amtsgericht Hamburg, HRB 000000 (fiktiv)',
  managingDirector: 'Demo-Geschäftsführung',
  email: 'service@nordgross.example',
  phone: '+49 40 0000000',
  iban: 'DE02120300000000202051',
  bic: 'BYLADEM1001',
  bank: 'Demo-Bank (Testdaten)',
} as const;
