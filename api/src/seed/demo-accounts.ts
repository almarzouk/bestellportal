/**
 * Öffentliche Demo-Zugänge (schreibgeschützt im Backend). Das Passwort ist absichtlich
 * veröffentlicht; diese Konten können nichts ändern. Interne Konten mit Schreibrecht
 * nutzen SEED_STAFF_PASSWORD und werden nicht veröffentlicht.
 */
export const DEMO_PASSWORD = 'Demo-Bestellportal-2026';

export const DEMO_ACCOUNTS = [
  {
    role: 'buyer',
    label: 'Einkäufer',
    portal: 'Kundenportal',
    email: 'demo.einkauf@seeblick-hotel.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'approver',
    label: 'Freigeber',
    portal: 'Kundenportal',
    email: 'demo.freigabe@seeblick-hotel.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'customer_admin',
    label: 'Kundenadmin',
    portal: 'Kundenportal',
    email: 'demo.kundenadmin@seeblick-hotel.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'buyer',
    label: 'Einkäufer (Gasthaus)',
    portal: 'Kundenportal',
    email: 'demo.einkauf@gasthaus-linde.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'buyer',
    label: 'Einkäufer (Kantine)',
    portal: 'Kundenportal',
    email: 'demo.einkauf@kantine-nordwerk.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'inside_sales',
    label: 'Innendienst',
    portal: 'Intern',
    email: 'demo.innendienst@nordgross.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'field_sales',
    label: 'Außendienst',
    portal: 'Außendienst-App',
    email: 'demo.aussendienst@nordgross.example',
    password: DEMO_PASSWORD,
  },
  {
    role: 'admin',
    label: 'Admin',
    portal: 'Intern',
    email: 'demo.admin@nordgross.example',
    password: DEMO_PASSWORD,
  },
] as const;
