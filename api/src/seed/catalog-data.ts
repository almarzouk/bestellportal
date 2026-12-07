/**
 * Sortiment des fiktiven Gastro-Großhändlers „Nordgroß Gastrobedarf“:
 * 8 Hauptgruppen × 5 Kategorien = 40 Kategorien. Marken sind erfunden.
 */
export interface CategorySeed {
  name: string;
  /** Basisnamen, aus denen Produkte gebildet werden */
  bases: string[];
  /** Variantendimension: Bezeichnung + Werte */
  variants: { label: string; values: string[]; attr?: string; unit?: string };
  baseUnit: string;
  pack: [number, number][]; // [Stück pro VPE, Mindestmenge]
  priceRange: [number, number]; // Euro netto pro Basiseinheit
  vat?: 7 | 19;
  materials?: string[];
}

export interface GroupSeed {
  name: string;
  icon: string;
  categories: CategorySeed[];
}

export const BRANDS = [
  'Hansekoch',
  'Elbstahl',
  'Küstenglas',
  'Nordline',
  'Selbach Porzellan',
  'GastroPro',
  'Weserwerk',
  'Alsterhaus Profi',
  'Brandung',
  'Friesenkraft',
  'Lindenhof',
  'Kontor 21',
];

export const QUALIFIERS = ['Profi', 'Premium', 'Classic', 'Eco', 'Basic', 'Gastro', 'Plus', 'Select'];

export const GROUPS: GroupSeed[] = [
  {
    name: 'Kochen & Zubereiten',
    icon: 'kochen',
    categories: [
      {
        name: 'Töpfe & Kasserollen',
        bases: ['Kochtopf', 'Bratentopf', 'Suppentopf', 'Stielkasserolle', 'Fleischtopf', 'Gemüsetopf'],
        variants: {
          label: 'Durchmesser',
          values: ['16 cm', '20 cm', '24 cm', '28 cm', '32 cm'],
          attr: 'durchmesser',
          unit: 'cm',
        },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [18, 140],
        materials: ['Edelstahl 18/10', 'Aluminium', 'Gusseisen'],
      },
      {
        name: 'Pfannen',
        bases: ['Bratpfanne', 'Schmorpfanne', 'Crêpepfanne', 'Wokpfanne', 'Servierpfanne', 'Grillpfanne'],
        variants: {
          label: 'Durchmesser',
          values: ['20 cm', '24 cm', '28 cm', '32 cm'],
          attr: 'durchmesser',
          unit: 'cm',
        },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [15, 95],
        materials: ['Edelstahl', 'Aluminium beschichtet', 'Eisen', 'Kupfer'],
      },
      {
        name: 'Gastronormbehälter',
        bases: [
          'GN-Behälter 1/1',
          'GN-Behälter 1/2',
          'GN-Behälter 1/3',
          'GN-Behälter 1/4',
          'GN-Deckel',
          'GN-Lochblech',
        ],
        variants: {
          label: 'Tiefe',
          values: ['20 mm', '40 mm', '65 mm', '100 mm', '150 mm'],
          attr: 'tiefe',
          unit: 'mm',
        },
        baseUnit: 'Stück',
        pack: [
          [1, 1],
          [6, 6],
        ],
        priceRange: [6, 38],
        materials: ['Edelstahl', 'Polycarbonat', 'Polypropylen'],
      },
      {
        name: 'Messer & Schneiden',
        bases: ['Kochmesser', 'Ausbeinmesser', 'Brotmesser', 'Gemüsemesser', 'Filetiermesser', 'Santoku'],
        variants: {
          label: 'Klingenlänge',
          values: ['12 cm', '16 cm', '20 cm', '26 cm'],
          attr: 'klingenlaenge',
          unit: 'cm',
        },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [9, 120],
        materials: ['Chrom-Molybdän-Stahl', 'Damaszenerstahl'],
      },
      {
        name: 'Küchenhelfer',
        bases: [
          'Schneebesen',
          'Schöpfkelle',
          'Pfannenwender',
          'Teigschaber',
          'Siebkelle',
          'Grillzange',
          'Spritzbeutel',
        ],
        variants: {
          label: 'Länge',
          values: ['25 cm', '30 cm', '35 cm', '45 cm'],
          attr: 'laenge',
          unit: 'cm',
        },
        baseUnit: 'Stück',
        pack: [
          [1, 1],
          [6, 6],
        ],
        priceRange: [2.5, 24],
        materials: ['Edelstahl', 'Silikon', 'Nylon'],
      },
    ],
  },
  {
    name: 'Tisch & Service',
    icon: 'tisch',
    categories: [
      {
        name: 'Teller',
        bases: [
          'Flacher Teller',
          'Tiefer Teller',
          'Dessertteller',
          'Brotteller',
          'Pastateller',
          'Platzteller',
        ],
        variants: {
          label: 'Durchmesser',
          values: ['17 cm', '21 cm', '27 cm', '31 cm'],
          attr: 'durchmesser',
          unit: 'cm',
        },
        baseUnit: 'Stück',
        pack: [
          [6, 6],
          [12, 12],
        ],
        priceRange: [2.8, 16],
        materials: ['Porzellan', 'Hotelporzellan', 'Steinzeug'],
      },
      {
        name: 'Besteck',
        bases: ['Tafelmesser', 'Tafelgabel', 'Tafellöffel', 'Kaffeelöffel', 'Dessertgabel', 'Steakmesser'],
        variants: { label: 'Serie', values: ['Hamburg', 'Bremen', 'Kiel', 'Lübeck'], attr: 'serie' },
        baseUnit: 'Stück',
        pack: [[12, 12]],
        priceRange: [0.9, 6.5],
        materials: ['Edelstahl 18/10', 'Edelstahl 18/0'],
      },
      {
        name: 'Trinkgläser',
        bases: ['Wasserglas', 'Longdrinkglas', 'Saftglas', 'Becherglas', 'Tumbler'],
        variants: {
          label: 'Inhalt',
          values: ['0,2 l', '0,3 l', '0,4 l', '0,5 l'],
          attr: 'inhalt',
          unit: 'l',
        },
        baseUnit: 'Stück',
        pack: [
          [6, 6],
          [12, 12],
          [24, 24],
        ],
        priceRange: [0.9, 5.5],
        materials: ['Glas', 'Kristallglas', 'gehärtetes Glas'],
      },
      {
        name: 'Stielgläser',
        bases: [
          'Weißweinglas',
          'Rotweinglas',
          'Sektkelch',
          'Bierglas Pils',
          'Weizenbierglas',
          'Cocktailschale',
        ],
        variants: {
          label: 'Inhalt',
          values: ['0,1 l', '0,2 l', '0,3 l', '0,5 l'],
          attr: 'inhalt',
          unit: 'l',
        },
        baseUnit: 'Stück',
        pack: [
          [6, 6],
          [12, 12],
        ],
        priceRange: [1.9, 9.5],
        materials: ['Kristallglas', 'Glas'],
      },
      {
        name: 'Tassen & Kannen',
        bases: [
          'Kaffeetasse mit Untertasse',
          'Espressotasse',
          'Cappuccinotasse',
          'Kaffeekanne',
          'Teekanne',
          'Milchkännchen',
        ],
        variants: {
          label: 'Inhalt',
          values: ['0,09 l', '0,2 l', '0,3 l', '0,6 l'],
          attr: 'inhalt',
          unit: 'l',
        },
        baseUnit: 'Stück',
        pack: [
          [6, 6],
          [12, 12],
        ],
        priceRange: [2.2, 19],
        materials: ['Porzellan', 'Steinzeug', 'Edelstahl'],
      },
    ],
  },
  {
    name: 'Buffet & Bar',
    icon: 'buffet',
    categories: [
      {
        name: 'Chafing Dishes',
        bases: ['Chafing Dish GN 1/1', 'Chafing Dish rund', 'Suppenstation', 'Rolltop-Chafing', 'Brennpaste'],
        variants: {
          label: 'Ausführung',
          values: ['Standard', 'Induktion', 'Elektrisch'],
          attr: 'ausfuehrung',
        },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [12, 260],
        materials: ['Edelstahl'],
      },
      {
        name: 'Servierplatten',
        bases: ['Servierplatte oval', 'Servierplatte rechteckig', 'Etagere', 'Holzbrett', 'Schieferplatte'],
        variants: {
          label: 'Größe',
          values: ['30 cm', '40 cm', '50 cm', '60 cm'],
          attr: 'groesse',
          unit: 'cm',
        },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [6, 58],
        materials: ['Edelstahl', 'Melamin', 'Akazienholz', 'Schiefer'],
      },
      {
        name: 'Barzubehör',
        bases: ['Shaker', 'Barsieb', 'Jigger', 'Barlöffel', 'Stößel', 'Eiszange'],
        variants: {
          label: 'Ausführung',
          values: ['Edelstahl', 'Kupfer', 'Schwarz matt'],
          attr: 'ausfuehrung',
        },
        baseUnit: 'Stück',
        pack: [
          [1, 1],
          [6, 6],
        ],
        priceRange: [2, 32],
      },
      {
        name: 'Getränkespender',
        bases: ['Saftdispenser', 'Wasserkaraffe', 'Thermoskanne', 'Getränkespender mit Hahn'],
        variants: { label: 'Inhalt', values: ['1 l', '2 l', '5 l', '8 l'], attr: 'inhalt', unit: 'l' },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [8, 120],
        materials: ['Glas', 'Polycarbonat', 'Edelstahl'],
      },
      {
        name: 'Tischdeko',
        bases: ['Teelichthalter', 'Tischnummernständer', 'Menükartenhalter', 'Blumenvase', 'Kerze'],
        variants: { label: 'Farbe', values: ['Weiß', 'Schwarz', 'Gold', 'Grau'], attr: 'farbe' },
        baseUnit: 'Stück',
        pack: [
          [6, 6],
          [12, 12],
        ],
        priceRange: [0.6, 12],
      },
    ],
  },
  {
    name: 'Reinigung & Hygiene',
    icon: 'reinigung',
    categories: [
      {
        name: 'Spülmittel',
        bases: ['Maschinenspülmittel', 'Klarspüler', 'Handspülmittel', 'Gläserspülmittel', 'Entkalker'],
        variants: { label: 'Gebinde', values: ['1 l', '5 l', '10 l', '25 l'], attr: 'gebinde', unit: 'l' },
        baseUnit: 'Kanister',
        pack: [
          [1, 1],
          [2, 2],
          [4, 4],
        ],
        priceRange: [3.5, 68],
      },
      {
        name: 'Flächenreinigung',
        bases: [
          'Allzweckreiniger',
          'Fettlöser',
          'Edelstahlpflege',
          'Bodenreiniger',
          'Grillreiniger',
          'Desinfektionsreiniger',
        ],
        variants: { label: 'Gebinde', values: ['0,75 l', '1 l', '5 l', '10 l'], attr: 'gebinde', unit: 'l' },
        baseUnit: 'Flasche',
        pack: [
          [6, 6],
          [2, 2],
        ],
        priceRange: [2.2, 42],
      },
      {
        name: 'Handhygiene',
        bases: ['Handwaschlotion', 'Händedesinfektion', 'Hautschutzcreme', 'Seifenspender'],
        variants: { label: 'Gebinde', values: ['0,5 l', '1 l', '5 l'], attr: 'gebinde', unit: 'l' },
        baseUnit: 'Flasche',
        pack: [
          [6, 6],
          [12, 12],
        ],
        priceRange: [1.8, 29],
      },
      {
        name: 'Papier & Spender',
        bases: ['Falthandtücher', 'Toilettenpapier', 'Küchenrolle', 'Putzrolle', 'Handtuchspender'],
        variants: { label: 'Lagen', values: ['1-lagig', '2-lagig', '3-lagig'], attr: 'lagen' },
        baseUnit: 'Packung',
        pack: [
          [1, 1],
          [5, 5],
        ],
        priceRange: [2.5, 45],
      },
      {
        name: 'Reinigungsgeräte',
        bases: [
          'Wischmopp-Set',
          'Eimer mit Presse',
          'Bodenwischer',
          'Schwammtuch',
          'Spülbürste',
          'Scheuerpad',
        ],
        variants: { label: 'Farbe', values: ['Blau', 'Rot', 'Gelb', 'Grün'], attr: 'farbe' },
        baseUnit: 'Stück',
        pack: [
          [1, 1],
          [10, 10],
        ],
        priceRange: [0.8, 55],
      },
    ],
  },
  {
    name: 'Einweg & To-go',
    icon: 'togo',
    categories: [
      {
        name: 'Becher & Deckel',
        bases: [
          'Kaffeebecher Pappe',
          'Kaltgetränkebecher PLA',
          'Deckel für Kaffeebecher',
          'Smoothiebecher',
          'Mehrwegbecher',
        ],
        variants: {
          label: 'Inhalt',
          values: ['0,2 l', '0,3 l', '0,4 l', '0,5 l'],
          attr: 'inhalt',
          unit: 'l',
        },
        baseUnit: 'Stück',
        pack: [
          [50, 50],
          [100, 500],
          [1000, 1000],
        ],
        priceRange: [0.04, 0.6],
      },
      {
        name: 'Menüboxen',
        bases: ['Menübox Bagasse', 'Burgerbox', 'Pastabox', 'Salatschale', 'Suppenbecher', 'Pizzakarton'],
        variants: { label: 'Größe', values: ['S', 'M', 'L', 'XL'], attr: 'groesse' },
        baseUnit: 'Stück',
        pack: [
          [50, 50],
          [100, 300],
        ],
        priceRange: [0.08, 0.9],
      },
      {
        name: 'Servietten',
        bases: ['Serviette Tissue', 'Serviette Airlaid', 'Stoffserviette', 'Bestecktasche'],
        variants: { label: 'Format', values: ['24x24 cm', '33x33 cm', '40x40 cm'], attr: 'format' },
        baseUnit: 'Packung',
        pack: [
          [1, 1],
          [10, 10],
        ],
        priceRange: [1.5, 24],
      },
      {
        name: 'Folien & Beutel',
        bases: ['Frischhaltefolie', 'Alufolie', 'Vakuumbeutel', 'Bratschlauch', 'Müllbeutel'],
        variants: { label: 'Breite', values: ['30 cm', '45 cm', '60 cm'], attr: 'breite', unit: 'cm' },
        baseUnit: 'Rolle',
        pack: [
          [1, 1],
          [6, 6],
        ],
        priceRange: [2.2, 36],
      },
      {
        name: 'Einwegbesteck',
        bases: ['Holzgabel', 'Holzmesser', 'Holzlöffel', 'Rührstäbchen', 'Trinkhalm Papier'],
        variants: { label: 'Länge', values: ['11 cm', '16 cm', '20 cm'], attr: 'laenge', unit: 'cm' },
        baseUnit: 'Stück',
        pack: [
          [100, 100],
          [1000, 1000],
        ],
        priceRange: [0.01, 0.08],
      },
    ],
  },
  {
    name: 'Lebensmittel',
    icon: 'lebensmittel',
    categories: [
      {
        name: 'Öle & Essig',
        bases: [
          'Rapsöl',
          'Sonnenblumenöl',
          'Olivenöl nativ extra',
          'Frittieröl',
          'Balsamicoessig',
          'Weißweinessig',
        ],
        variants: { label: 'Gebinde', values: ['1 l', '5 l', '10 l'], attr: 'gebinde', unit: 'l' },
        baseUnit: 'Flasche',
        pack: [
          [6, 6],
          [2, 2],
          [1, 1],
        ],
        priceRange: [2.2, 48],
        vat: 7,
      },
      {
        name: 'Nudeln & Reis',
        bases: ['Spaghetti', 'Penne Rigate', 'Fusilli', 'Basmatireis', 'Langkornreis', 'Risottoreis'],
        variants: {
          label: 'Gebinde',
          values: ['1 kg', '3 kg', '5 kg', '10 kg'],
          attr: 'gebinde',
          unit: 'kg',
        },
        baseUnit: 'Beutel',
        pack: [
          [1, 1],
          [4, 4],
        ],
        priceRange: [1.6, 28],
        vat: 7,
      },
      {
        name: 'Gewürze',
        bases: [
          'Pfeffer schwarz gemahlen',
          'Paprika edelsüß',
          'Meersalz fein',
          'Curry',
          'Kräuter der Provence',
          'Muskat gemahlen',
        ],
        variants: { label: 'Gebinde', values: ['250 g', '500 g', '1 kg'], attr: 'gebinde', unit: 'g' },
        baseUnit: 'Dose',
        pack: [
          [1, 1],
          [6, 6],
        ],
        priceRange: [2.4, 34],
        vat: 7,
      },
      {
        name: 'Konserven',
        bases: [
          'Tomaten gehackt',
          'Kichererbsen',
          'Kidneybohnen',
          'Mais',
          'Champignons geschnitten',
          'Thunfisch in Öl',
        ],
        variants: { label: 'Dose', values: ['400 g', '850 g', '2,5 kg'], attr: 'gebinde', unit: 'g' },
        baseUnit: 'Dose',
        pack: [
          [6, 6],
          [12, 12],
        ],
        priceRange: [0.8, 14],
        vat: 7,
      },
      {
        name: 'Saucen & Fonds',
        bases: [
          'Bratensauce Pulver',
          'Gemüsebrühe',
          'Hühnerfond',
          'Sauce Hollandaise',
          'Ketchup',
          'Mayonnaise',
        ],
        variants: { label: 'Gebinde', values: ['1 kg', '2,5 kg', '5 kg'], attr: 'gebinde', unit: 'kg' },
        baseUnit: 'Eimer',
        pack: [
          [1, 1],
          [2, 2],
        ],
        priceRange: [3.5, 39],
        vat: 7,
      },
    ],
  },
  {
    name: 'Getränke',
    icon: 'getraenke',
    categories: [
      {
        name: 'Kaffee',
        bases: [
          'Kaffeebohnen Crema',
          'Espressobohnen',
          'Filterkaffee gemahlen',
          'Kaffeepads',
          'Entkoffeiniert',
        ],
        variants: { label: 'Gebinde', values: ['500 g', '1 kg', '6 kg'], attr: 'gebinde', unit: 'g' },
        baseUnit: 'Beutel',
        pack: [
          [1, 1],
          [6, 6],
        ],
        priceRange: [6, 120],
        vat: 7,
      },
      {
        name: 'Tee',
        bases: ['Schwarzer Tee', 'Grüner Tee', 'Pfefferminztee', 'Kamillentee', 'Früchtetee', 'Rooibos'],
        variants: { label: 'Packung', values: ['25 Beutel', '100 Beutel', '250 g lose'], attr: 'packung' },
        baseUnit: 'Packung',
        pack: [
          [1, 1],
          [10, 10],
        ],
        priceRange: [2.2, 26],
        vat: 7,
      },
      {
        name: 'Säfte',
        bases: ['Orangensaft', 'Apfelsaft naturtrüb', 'Multivitaminsaft', 'Tomatensaft', 'Rhabarbernektar'],
        variants: {
          label: 'Gebinde',
          values: ['0,2 l', '1 l', '5 l Bag-in-Box'],
          attr: 'gebinde',
          unit: 'l',
        },
        baseUnit: 'Flasche',
        pack: [
          [12, 12],
          [6, 6],
          [1, 1],
        ],
        priceRange: [0.6, 22],
        vat: 19,
      },
      {
        name: 'Wasser & Softdrinks',
        bases: [
          'Mineralwasser still',
          'Mineralwasser medium',
          'Cola',
          'Zitronenlimonade',
          'Apfelschorle',
          'Tonic Water',
        ],
        variants: {
          label: 'Gebinde',
          values: ['0,33 l', '0,5 l', '0,75 l', '1 l'],
          attr: 'gebinde',
          unit: 'l',
        },
        baseUnit: 'Flasche',
        pack: [
          [12, 12],
          [24, 24],
        ],
        priceRange: [0.35, 1.9],
        vat: 19,
      },
      {
        name: 'Sirupe',
        bases: ['Sirup Vanille', 'Sirup Karamell', 'Sirup Haselnuss', 'Sirup Holunder', 'Sirup Minze'],
        variants: { label: 'Flasche', values: ['0,7 l', '1 l'], attr: 'gebinde', unit: 'l' },
        baseUnit: 'Flasche',
        pack: [[6, 6]],
        priceRange: [5.5, 14],
        vat: 19,
      },
    ],
  },
  {
    name: 'Ausstattung & Textil',
    icon: 'ausstattung',
    categories: [
      {
        name: 'Kochbekleidung',
        bases: ['Kochjacke', 'Kochhose', 'Schürze', 'Kochmütze', 'Halstuch'],
        variants: { label: 'Größe', values: ['S', 'M', 'L', 'XL', 'XXL'], attr: 'groesse' },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [6, 49],
      },
      {
        name: 'Tischwäsche',
        bases: ['Tischdecke', 'Mitteldecke', 'Tischläufer', 'Moltonauflage', 'Stoffserviette Damast'],
        variants: { label: 'Format', values: ['80x80 cm', '130x170 cm', '150x250 cm'], attr: 'format' },
        baseUnit: 'Stück',
        pack: [
          [1, 1],
          [10, 10],
        ],
        priceRange: [3, 48],
      },
      {
        name: 'Kleingeräte',
        bases: ['Stabmixer', 'Wasserkocher', 'Toaster', 'Waffeleisen', 'Saftpresse', 'Vakuumierer'],
        variants: { label: 'Leistung', values: ['350 W', '750 W', '1200 W'], attr: 'leistung', unit: 'W' },
        baseUnit: 'Stück',
        pack: [[1, 1]],
        priceRange: [29, 390],
      },
      {
        name: 'Aufbewahrung',
        bases: ['Lagerbehälter', 'Zutatenbehälter', 'Vorratsdose', 'Schneidebrett HACCP', 'Etikettenrolle'],
        variants: { label: 'Inhalt', values: ['1 l', '4 l', '10 l', '20 l'], attr: 'inhalt', unit: 'l' },
        baseUnit: 'Stück',
        pack: [
          [1, 1],
          [4, 4],
        ],
        priceRange: [2, 36],
        materials: ['Polypropylen', 'Polycarbonat', 'Edelstahl'],
      },
      {
        name: 'Arbeitsschutz',
        bases: [
          'Einmalhandschuhe Nitril',
          'Schnittschutzhandschuh',
          'Haarnetz',
          'Mundschutz',
          'Sicherheitsschuhe',
        ],
        variants: { label: 'Größe', values: ['S', 'M', 'L', 'XL'], attr: 'groesse' },
        baseUnit: 'Packung',
        pack: [
          [1, 1],
          [10, 10],
        ],
        priceRange: [3, 79],
      },
    ],
  },
];

/** Branchen der Kunden mit typischen Namensmustern */
export const CUSTOMER_TYPES = [
  {
    industry: 'Hotel',
    prefix: ['Hotel', 'Landhotel', 'Parkhotel', 'Strandhotel', 'Hotel am'],
    legal: ['GmbH', 'GmbH & Co. KG'],
  },
  {
    industry: 'Restaurant',
    prefix: ['Restaurant', 'Gasthaus', 'Wirtshaus', 'Trattoria', 'Brasserie'],
    legal: ['GmbH', 'e.K.', 'UG (haftungsbeschränkt)'],
  },
  {
    industry: 'Café & Bäckerei',
    prefix: ['Café', 'Bäckerei', 'Konditorei', 'Kaffeerösterei'],
    legal: ['GmbH', 'e.K.', 'OHG'],
  },
  { industry: 'Kantine', prefix: ['Kantine', 'Betriebsgastronomie', 'Mensa-Service'], legal: ['GmbH', 'AG'] },
  {
    industry: 'Catering',
    prefix: ['Catering', 'Partyservice', 'Eventcatering'],
    legal: ['GmbH', 'GbR', 'UG (haftungsbeschränkt)'],
  },
  {
    industry: 'Pflege & Klinik',
    prefix: ['Seniorenresidenz', 'Klinikverpflegung', 'Pflegeheim'],
    legal: ['gGmbH', 'GmbH'],
  },
  {
    industry: 'Bar & Club',
    prefix: ['Bar', 'Weinbar', 'Cocktailbar', 'Brauhaus'],
    legal: ['GmbH', 'UG (haftungsbeschränkt)'],
  },
];

export const NAME_SUFFIX = [
  'Seeblick',
  'Zur Linde',
  'Am Markt',
  'Alte Mühle',
  'Hafenblick',
  'Lindenhof',
  'Elbterrassen',
  'Rosengarten',
  'Am Deich',
  'Kaiserhof',
  'Sonnenhang',
  'Waldesruh',
  'Fischerhaus',
  'Ratskeller',
  'Kranichhof',
  'Leuchtturm',
  'Am Stadtpark',
  'Grüner Baum',
  'Goldener Hirsch',
  'Weißes Rössl',
];
