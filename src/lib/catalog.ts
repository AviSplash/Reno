import type {
  Accessory,
  FloorPlanProject,
  FlooringMaterial,
  Item,
  PaintMaterial,
  PlanSettings,
  Room,
  TrimMaterial,
  WoodPart,
  WoodProject,
  WoodSettings,
  WoodStock,
} from './model';
import { uid } from './id';
import { defaultPlan } from './flooring';
import { searchLinks } from './links';

/* Prices are rough placeholders: edit them to match your local store. */

const acc = (name: string, basis: Accessory['basis'], perUnit: number, unitName: string, price: number): Accessory => ({
  id: uid(),
  name,
  basis,
  perUnit,
  unitName,
  price,
  links: [],
});

const storeLinks = (q: string) =>
  searchLinks(q)
    .filter((l) => l.label === 'Home Depot' || l.label === "Lowe's" || l.label === 'Amazon' || l.label === 'YouTube how-to')
    .map((l) => ({ id: uid(), url: l.url, label: l.label, kind: l.kind }));

type MatSeed = Omit<FlooringMaterial, 'id' | 'links' | 'accessories'> & { accessories?: Accessory[]; search?: string };

const FLOORING_SEEDS: () => MatSeed[] = () => [
  {
    name: 'LVP plank 7" × 48"',
    type: 'plank',
    length: 48,
    width: 7,
    thickness: 0.2,
    grout: 0,
    piecesPerBox: 10,
    price: 2.49,
    priceUnit: 'sqft',
    overagePct: 5,
    color: '#b08a5e',
    search: 'luxury vinyl plank flooring 7 x 48',
    accessories: [acc('Underlayment roll', 'area', 100, 'roll', 32), acc('Transition strip', 'doorway', 1, 'strip', 24)],
  },
  {
    name: 'LVP wide plank 9" × 60"',
    type: 'plank',
    length: 60,
    width: 9,
    thickness: 0.25,
    grout: 0,
    piecesPerBox: 8,
    price: 3.29,
    priceUnit: 'sqft',
    overagePct: 5,
    color: '#9c7a55',
    search: 'luxury vinyl plank 9 x 60',
    accessories: [acc('Underlayment roll', 'area', 100, 'roll', 32), acc('Transition strip', 'doorway', 1, 'strip', 24)],
  },
  {
    name: 'Laminate 7.5" × 47.5"',
    type: 'plank',
    length: 47.5,
    width: 7.5,
    thickness: 0.47,
    grout: 0,
    piecesPerBox: 8,
    price: 1.99,
    priceUnit: 'sqft',
    overagePct: 7,
    color: '#c29d6c',
    search: 'laminate flooring 7.5 x 47',
    accessories: [acc('Foam underlayment', 'area', 100, 'roll', 25)],
  },
  {
    name: 'Engineered hardwood 7.5" × 75"',
    type: 'plank',
    length: 75,
    width: 7.5,
    thickness: 0.5,
    grout: 0,
    piecesPerBox: 6,
    price: 5.49,
    priceUnit: 'sqft',
    overagePct: 10,
    color: '#8a6a45',
    search: 'engineered hardwood flooring 7.5 in',
  },
  {
    name: 'Porcelain tile 12" × 24"',
    type: 'tile',
    length: 24,
    width: 12,
    thickness: 0.375,
    grout: 0.125,
    piecesPerBox: 8,
    price: 2.19,
    priceUnit: 'sqft',
    overagePct: 10,
    color: '#cfcac2',
    search: 'porcelain floor tile 12 x 24',
    accessories: [
      acc('Thinset mortar 50 lb', 'area', 50, 'bag', 24),
      acc('Sanded grout 25 lb', 'area', 100, 'bag', 22),
      acc('Tile spacers 1/8"', 'fixed', 1, 'bag', 6),
    ],
  },
  {
    name: 'Ceramic tile 12" × 12"',
    type: 'tile',
    length: 12,
    width: 12,
    thickness: 0.3,
    grout: 0.1875,
    piecesPerBox: 11,
    price: 1.29,
    priceUnit: 'sqft',
    overagePct: 10,
    color: '#d9d2c5',
    search: 'ceramic floor tile 12 x 12',
    accessories: [acc('Thinset mortar 50 lb', 'area', 60, 'bag', 24), acc('Sanded grout 25 lb', 'area', 80, 'bag', 22)],
  },
  {
    name: 'Porcelain tile 24" × 24"',
    type: 'tile',
    length: 24,
    width: 24,
    thickness: 0.375,
    grout: 0.125,
    piecesPerBox: 4,
    price: 2.79,
    priceUnit: 'sqft',
    overagePct: 10,
    color: '#bdb8ae',
    search: 'porcelain tile 24 x 24',
    accessories: [acc('Thinset mortar 50 lb', 'area', 45, 'bag', 24), acc('Unsanded grout 10 lb', 'area', 150, 'bag', 18)],
  },
  {
    name: 'Wood-look tile 8" × 48"',
    type: 'tile',
    length: 48,
    width: 8,
    thickness: 0.375,
    grout: 0.0625,
    piecesPerBox: 6,
    price: 2.59,
    priceUnit: 'sqft',
    overagePct: 10,
    color: '#a5835f',
    search: 'wood look porcelain tile 8 x 48',
    accessories: [acc('Thinset mortar 50 lb', 'area', 45, 'bag', 24), acc('Unsanded grout 10 lb', 'area', 150, 'bag', 18)],
  },
  {
    name: 'Subway tile 3" × 6"',
    type: 'tile',
    length: 6,
    width: 3,
    thickness: 0.3,
    grout: 0.0625,
    piecesPerBox: 80,
    price: 0.29,
    priceUnit: 'piece',
    overagePct: 10,
    color: '#f2f1ed',
    search: 'subway tile 3 x 6',
  },
  {
    name: 'Sheet vinyl 12 ft roll',
    type: 'sheet',
    length: 1200,
    width: 144,
    thickness: 0.1,
    grout: 0,
    piecesPerBox: 1,
    price: 1.29,
    priceUnit: 'sqft',
    overagePct: 5,
    color: '#b9b2a4',
    search: 'sheet vinyl flooring 12 ft',
  },
  {
    name: 'Carpet 12 ft roll',
    type: 'sheet',
    length: 1200,
    width: 144,
    thickness: 0.5,
    grout: 0,
    piecesPerBox: 1,
    price: 2.5,
    priceUnit: 'sqft',
    overagePct: 5,
    color: '#a7a39a',
    search: 'carpet 12 ft wide',
    accessories: [acc('Carpet pad', 'area', 9, 'sq yd', 6), acc('Tack strip 4 ft', 'perimeter', 4, 'strip', 1)],
  },
];

export function flooringCatalog(): FlooringMaterial[] {
  return FLOORING_SEEDS().map(({ search, accessories, ...m }) => ({
    ...m,
    id: uid(),
    links: storeLinks(search ?? m.name),
    accessories: accessories ?? [],
  }));
}

export function trimCatalog(): TrimMaterial[] {
  const t = (name: string, kind: TrimMaterial['kind'], stickLength: number, height: number, price: number, color = '#f4f1ea', search = name): TrimMaterial => ({
    id: uid(),
    name,
    kind,
    stickLength,
    height,
    price,
    overagePct: 10,
    color,
    links: storeLinks(search),
  });
  return [
    t('Baseboard 3-1/4" MDF, 16 ft', 'baseboard', 192, 3.25, 14, '#e8e2d6', 'MDF baseboard 3-1/4 in 16 ft'),
    t('Baseboard 5-1/4" MDF, 16 ft', 'baseboard', 192, 5.25, 22, '#e8e2d6', 'MDF baseboard 5-1/4 in 16 ft'),
    t('Shoe molding 1/2" × 3/4", 8 ft', 'shoe', 96, 0.75, 5, '#d8cfbf', 'shoe molding 8 ft'),
    t('Quarter round 3/4", 8 ft', 'quarter-round', 96, 0.75, 5, '#d8cfbf', 'quarter round molding 8 ft'),
    t('Crown molding 3-5/8", 8 ft', 'crown', 96, 3.625, 16, '#f7f4ee', 'crown molding 3-5/8 in 8 ft'),
    t('Crown molding 5-1/4", 12 ft', 'crown', 144, 5.25, 28, '#f7f4ee', 'crown molding 5-1/4 in 12 ft'),
    t('Chair rail 2-5/8", 8 ft', 'chair-rail', 96, 2.625, 12, '#efe9dc', 'chair rail molding 8 ft'),
    t('Door casing 2-1/4", 7 ft', 'casing', 84, 2.25, 9, '#f1ede4', 'door casing 2-1/4 in 7 ft'),
    t('Casing 3-1/2" craftsman, 8 ft', 'casing', 96, 3.5, 13, '#f1ede4', 'craftsman door casing 3-1/2 in'),
  ];
}

export function paintCatalog(): PaintMaterial[] {
  const p = (name: string, coverage: number, price: number, color: string, sheen: string): PaintMaterial => ({
    id: uid(),
    name,
    coverage,
    price,
    color,
    sheen,
    links: storeLinks(`${sheen} interior paint gallon`),
  });
  return [
    p('Wall paint (eggshell)', 350, 45, '#d9d4c7', 'eggshell'),
    p('Ceiling paint (flat white)', 400, 35, '#fbfbf8', 'flat'),
    p('Trim & door paint (semi-gloss)', 400, 52, '#ffffff', 'semi-gloss'),
    p('Primer', 300, 28, '#f0f0f0', 'primer'),
  ];
}

/* ------------------------------------------------------------------ */
/* Furniture / fixtures                                                */
/* ------------------------------------------------------------------ */

export type SymbolKind =
  | 'sofa'
  | 'sectional'
  | 'chair'
  | 'bed'
  | 'table'
  | 'round'
  | 'desk'
  | 'cabinet'
  | 'wallcab'
  | 'sink'
  | 'dsink'
  | 'stove'
  | 'fridge'
  | 'dishwasher'
  | 'toilet'
  | 'tub'
  | 'shower'
  | 'washer'
  | 'stairs'
  | 'rug'
  | 'tv'
  | 'shelf'
  | 'plant'
  | 'box'
  | 'circle'
  | 'heater';

export interface FurnitureType {
  key: string;
  name: string;
  category: string;
  symbol: SymbolKind;
  w: number;
  d: number;
  h: number;
  color?: string;
}

export const FURNITURE: FurnitureType[] = [
  // Living
  { key: 'sofa', name: 'Sofa', category: 'Living', symbol: 'sofa', w: 84, d: 38, h: 34 },
  { key: 'loveseat', name: 'Loveseat', category: 'Living', symbol: 'sofa', w: 64, d: 38, h: 34 },
  { key: 'sectional', name: 'Sectional (L)', category: 'Living', symbol: 'sectional', w: 112, d: 84, h: 34 },
  { key: 'armchair', name: 'Armchair', category: 'Living', symbol: 'chair', w: 34, d: 36, h: 36 },
  { key: 'recliner', name: 'Recliner', category: 'Living', symbol: 'chair', w: 38, d: 40, h: 40 },
  { key: 'coffee-table', name: 'Coffee table', category: 'Living', symbol: 'table', w: 48, d: 24, h: 18 },
  { key: 'end-table', name: 'End table', category: 'Living', symbol: 'table', w: 22, d: 22, h: 24 },
  { key: 'tv-stand', name: 'TV stand', category: 'Living', symbol: 'tv', w: 60, d: 18, h: 24 },
  { key: 'bookcase', name: 'Bookcase', category: 'Living', symbol: 'shelf', w: 36, d: 12, h: 72 },
  { key: 'rug-8x10', name: 'Rug 8×10', category: 'Living', symbol: 'rug', w: 120, d: 96, h: 0.5 },
  { key: 'rug-5x8', name: 'Rug 5×8', category: 'Living', symbol: 'rug', w: 96, d: 60, h: 0.5 },
  { key: 'plant', name: 'Plant', category: 'Living', symbol: 'plant', w: 18, d: 18, h: 48 },
  // Dining
  { key: 'dining-table', name: 'Dining table', category: 'Dining', symbol: 'table', w: 72, d: 40, h: 30 },
  { key: 'round-table', name: 'Round table', category: 'Dining', symbol: 'round', w: 48, d: 48, h: 30 },
  { key: 'dining-chair', name: 'Dining chair', category: 'Dining', symbol: 'chair', w: 20, d: 22, h: 36 },
  { key: 'bar-stool', name: 'Bar stool', category: 'Dining', symbol: 'circle', w: 18, d: 18, h: 30 },
  { key: 'buffet', name: 'Buffet / sideboard', category: 'Dining', symbol: 'cabinet', w: 60, d: 18, h: 34 },
  // Bedroom
  { key: 'bed-king', name: 'King bed', category: 'Bedroom', symbol: 'bed', w: 80, d: 84, h: 24 },
  { key: 'bed-queen', name: 'Queen bed', category: 'Bedroom', symbol: 'bed', w: 64, d: 84, h: 24 },
  { key: 'bed-full', name: 'Full bed', category: 'Bedroom', symbol: 'bed', w: 58, d: 79, h: 24 },
  { key: 'bed-twin', name: 'Twin bed', category: 'Bedroom', symbol: 'bed', w: 42, d: 79, h: 24 },
  { key: 'nightstand', name: 'Nightstand', category: 'Bedroom', symbol: 'cabinet', w: 24, d: 18, h: 26 },
  { key: 'dresser', name: 'Dresser', category: 'Bedroom', symbol: 'cabinet', w: 60, d: 20, h: 34 },
  { key: 'wardrobe', name: 'Wardrobe', category: 'Bedroom', symbol: 'cabinet', w: 48, d: 24, h: 72 },
  { key: 'crib', name: 'Crib', category: 'Bedroom', symbol: 'box', w: 30, d: 54, h: 36 },
  // Office
  { key: 'desk', name: 'Desk', category: 'Office', symbol: 'desk', w: 60, d: 30, h: 30 },
  { key: 'office-chair', name: 'Office chair', category: 'Office', symbol: 'circle', w: 26, d: 26, h: 40 },
  { key: 'file-cabinet', name: 'File cabinet', category: 'Office', symbol: 'cabinet', w: 15, d: 24, h: 28 },
  // Kitchen
  { key: 'base-cabinet', name: 'Base cabinet', category: 'Kitchen', symbol: 'cabinet', w: 24, d: 24, h: 34.5 },
  { key: 'wall-cabinet', name: 'Wall cabinet', category: 'Kitchen', symbol: 'wallcab', w: 30, d: 12, h: 30 },
  { key: 'sink-base', name: 'Sink (in base)', category: 'Kitchen', symbol: 'dsink', w: 36, d: 24, h: 34.5 },
  { key: 'island', name: 'Island', category: 'Kitchen', symbol: 'cabinet', w: 72, d: 36, h: 36 },
  { key: 'fridge', name: 'Refrigerator', category: 'Kitchen', symbol: 'fridge', w: 36, d: 30, h: 70 },
  { key: 'range', name: 'Range / stove', category: 'Kitchen', symbol: 'stove', w: 30, d: 26, h: 36 },
  { key: 'dishwasher', name: 'Dishwasher', category: 'Kitchen', symbol: 'dishwasher', w: 24, d: 24, h: 34 },
  { key: 'pantry', name: 'Pantry cabinet', category: 'Kitchen', symbol: 'cabinet', w: 24, d: 24, h: 84 },
  // Bath
  { key: 'toilet', name: 'Toilet', category: 'Bath', symbol: 'toilet', w: 20, d: 28, h: 30 },
  { key: 'vanity', name: 'Vanity', category: 'Bath', symbol: 'sink', w: 36, d: 21, h: 34 },
  { key: 'double-vanity', name: 'Double vanity', category: 'Bath', symbol: 'sink', w: 60, d: 22, h: 34 },
  { key: 'tub', name: 'Bathtub', category: 'Bath', symbol: 'tub', w: 60, d: 30, h: 20 },
  { key: 'shower-36', name: 'Shower 36×36', category: 'Bath', symbol: 'shower', w: 36, d: 36, h: 80 },
  { key: 'shower-60', name: 'Shower 60×32', category: 'Bath', symbol: 'shower', w: 60, d: 32, h: 80 },
  // Utility
  { key: 'washer', name: 'Washer', category: 'Utility', symbol: 'washer', w: 27, d: 30, h: 38 },
  { key: 'dryer', name: 'Dryer', category: 'Utility', symbol: 'washer', w: 27, d: 30, h: 38 },
  { key: 'water-heater', name: 'Water heater', category: 'Utility', symbol: 'heater', w: 22, d: 22, h: 60 },
  { key: 'furnace', name: 'Furnace', category: 'Utility', symbol: 'box', w: 22, d: 30, h: 48 },
  { key: 'utility-sink', name: 'Utility sink', category: 'Utility', symbol: 'sink', w: 24, d: 22, h: 34 },
  // Structure
  { key: 'stairs', name: 'Stairs', category: 'Structure', symbol: 'stairs', w: 36, d: 120, h: 108 },
  { key: 'column', name: 'Column', category: 'Structure', symbol: 'box', w: 12, d: 12, h: 96 },
  { key: 'fireplace', name: 'Fireplace', category: 'Structure', symbol: 'box', w: 60, d: 20, h: 48 },
  { key: 'closet-shelf', name: 'Closet rod / shelf', category: 'Structure', symbol: 'shelf', w: 48, d: 12, h: 66 },
  // Generic
  { key: 'box', name: 'Custom box', category: 'Generic', symbol: 'box', w: 24, d: 24, h: 24 },
  { key: 'circle', name: 'Custom circle', category: 'Generic', symbol: 'circle', w: 24, d: 24, h: 24 },
];

export const FURNITURE_BY_KEY: Record<string, FurnitureType> = Object.fromEntries(FURNITURE.map((f) => [f.key, f]));

export function makeItem(key: string, x: number, y: number, extra: Partial<Item> = {}): Item {
  const f = FURNITURE_BY_KEY[key] ?? FURNITURE_BY_KEY.box;
  return { id: uid(), type: f.key, name: f.name, x, y, w: f.w, d: f.d, h: f.h, rotation: 0, ...extra };
}

/* ------------------------------------------------------------------ */
/* Woodworking stock                                                   */
/* ------------------------------------------------------------------ */

export function lumberCatalog(): WoodStock[] {
  const b = (name: string, t: number, w: number, price: number, color = '#e2c48f'): WoodStock => ({
    id: uid(),
    name,
    kind: 'board',
    thickness: t,
    width: w,
    length: 96,
    price,
    color,
    links: storeLinks(`${name} lumber 8 ft`),
  });
  const s = (name: string, t: number, price: number, color: string): WoodStock => ({
    id: uid(),
    name,
    kind: 'sheet',
    thickness: t,
    width: 48,
    length: 96,
    price,
    color,
    links: storeLinks(`${name} 4 x 8 sheet`),
  });
  return [
    b('2x4', 1.5, 3.5, 4.5),
    b('2x2', 1.5, 1.5, 3.5),
    b('2x6', 1.5, 5.5, 7),
    b('2x8', 1.5, 7.25, 10),
    b('2x10', 1.5, 9.25, 14),
    b('2x12', 1.5, 11.25, 18),
    b('4x4', 3.5, 3.5, 12, '#d6b37a'),
    b('1x2', 0.75, 1.5, 3, '#ecd3a5'),
    b('1x3', 0.75, 2.5, 4, '#ecd3a5'),
    b('1x4', 0.75, 3.5, 6, '#ecd3a5'),
    b('1x6', 0.75, 5.5, 9, '#ecd3a5'),
    b('1x8', 0.75, 7.25, 12, '#ecd3a5'),
    b('1x10', 0.75, 9.25, 16, '#ecd3a5'),
    b('1x12', 0.75, 11.25, 20, '#ecd3a5'),
    s('Plywood 3/4"', 0.71875, 62, '#d9b98a'),
    s('Plywood 1/2"', 0.46875, 45, '#dcc095'),
    s('Plywood 1/4"', 0.21875, 28, '#e3cba3'),
    s('MDF 3/4"', 0.75, 45, '#b89c7a'),
    s('OSB 7/16"', 0.4375, 18, '#c9a56b'),
  ];
}

/* ------------------------------------------------------------------ */
/* Project factories                                                   */
/* ------------------------------------------------------------------ */

export function defaultPlanSettings(): PlanSettings {
  return {
    units: 'imperial',
    gridSize: 6,
    snap: true,
    wallThickness: 4.5,
    ceilingHeight: 96,
    theme: 'paper',
    show: { grid: true, dims: true, flooring: true, trim: true, items: true, notes: true, areas: true, openings: true },
    lock: { rooms: false, openings: false, items: false, notes: false },
    currency: '$',
    taxPct: 0,
  };
}

const now = () => new Date().toISOString();

export function rectRoom(name: string, x: number, y: number, w: number, h: number, extra: Partial<Room> = {}): Room {
  return {
    id: uid(),
    name,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    trims: [],
    flooring: null,
    paint: null,
    ...extra,
  };
}

export function newFloorPlan(name: string, sample = false): FloorPlanProject {
  const materials = flooringCatalog();
  const trims = trimCatalog();
  const paints = paintCatalog();
  const p: FloorPlanProject = {
    id: uid(14),
    kind: 'floorplan',
    version: 1,
    name,
    createdAt: now(),
    updatedAt: now(),
    settings: defaultPlanSettings(),
    rooms: [],
    walls: [],
    openings: [],
    items: [],
    notes: [],
    dimensions: [],
    materials: materials.slice(0, 2).concat(materials.slice(4, 6)),
    trims: [trims[0], trims[3], trims[4], trims[7]],
    paints: paints.slice(0, 2),
    extras: [],
    links: [],
    purchased: {},
  };
  if (sample) fillSample(p);
  return p;
}

function fillSample(p: FloorPlanProject) {
  const lvp = p.materials[0];
  const tile = p.materials[2];
  const base = p.trims[0];
  const crown = p.trims[2];
  const casing = p.trims[3];
  const living = rectRoom('Living room', 0, 0, 192, 168);
  const kitchen = rectRoom('Kitchen', 192, 0, 144, 168);
  const bedroom = rectRoom('Bedroom', 0, 168, 120, 120);
  const bath = rectRoom('Bath', 120, 168, 96, 60);
  const closet = rectRoom('Closet', 120, 228, 96, 60);
  living.flooring = { ...defaultPlan(lvp) };
  bedroom.flooring = { ...defaultPlan(lvp), angle: 90 };
  kitchen.flooring = { ...defaultPlan(tile), pattern: 'third' };
  bath.flooring = { ...defaultPlan(tile), pattern: 'third' };
  living.trims = [
    { trimId: base.id, excludeEdges: [], skipDoors: true },
    { trimId: crown.id, excludeEdges: [], skipDoors: false },
  ];
  bedroom.trims = [{ trimId: base.id, excludeEdges: [], skipDoors: true }];
  bedroom.paint = { paintId: p.paints[0].id, walls: true, ceiling: true, ceilingPaintId: p.paints[1].id, coats: 2 };
  p.rooms = [living, kitchen, bedroom, bath, closet];
  const door = (host: Room, edge: number, t: number, width = 32, extra: Partial<FloorPlanProject['openings'][number]> = {}) => ({
    id: uid(),
    type: 'door' as const,
    host: { kind: 'room' as const, id: host.id, edge },
    t,
    width,
    height: 80,
    casingId: casing.id,
    casingSides: 2 as const,
    ...extra,
  });
  p.openings = [
    door(bedroom, 0, 84, 32),
    door(bath, 0, 30, 28, { flipSide: true }),
    door(closet, 3, 30, 48, { type: 'slider' }),
    { ...door(living, 1, 96, 60), type: 'opening', casingId: undefined },
    door(living, 3, 40, 36, { notes: 'Front door' }),
    { id: uid(), type: 'window', host: { kind: 'room', id: living.id, edge: 0 }, t: 96, width: 60, height: 48, sill: 30 },
    { id: uid(), type: 'window', host: { kind: 'room', id: kitchen.id, edge: 0 }, t: 72, width: 36, height: 36, sill: 42 },
    { id: uid(), type: 'window', host: { kind: 'room', id: bedroom.id, edge: 2 }, t: 60, width: 48, height: 48, sill: 30 },
  ];
  p.items = [
    makeItem('rug-8x10', 96, 96),
    makeItem('sofa', 96, 140, { rotation: 180, notes: 'Measure the doorway before ordering: 38" deep.', showNote: true, buy: true, price: 899 }),
    makeItem('coffee-table', 96, 92),
    makeItem('tv-stand', 96, 12),
    makeItem('armchair', 28, 80, { rotation: 270 }),
    makeItem('bed-queen', 42, 240, { rotation: 270 }),
    makeItem('nightstand', 9, 194, { rotation: 270 }),
    makeItem('dresser', 110, 228, { rotation: 90 }),
    makeItem('toilet', 202, 182, { rotation: 90 }),
    makeItem('vanity', 130.5, 210, { rotation: 270, w: 30 }),
    makeItem('tub', 186, 213),
    makeItem('base-cabinet', 216, 12, { w: 48 }),
    makeItem('sink-base', 258, 12),
    makeItem('dishwasher', 288, 12),
    makeItem('range', 323, 60, { rotation: 90 }),
    makeItem('fridge', 321, 148, { rotation: 90 }),
    makeItem('island', 262, 96),
  ];
  p.notes = [{ id: uid(), x: 270, y: 150, text: 'Check for subfloor damage near the fridge before tiling.' }];
  p.dimensions = [{ id: uid(), a: { x: 0, y: 288 }, b: { x: 216, y: 288 }, offset: 24 }];
  p.links = [
    { id: uid(), url: 'https://www.youtube.com/results?search_query=how+to+install+luxury+vinyl+plank', label: 'How to install LVP (YouTube search)', kind: 'video' },
    { id: uid(), url: 'https://www.youtube.com/results?search_query=how+to+cope+crown+molding', label: 'Coping crown molding (YouTube search)', kind: 'video' },
    { id: uid(), url: 'https://www.homedepot.com/s/luxury%20vinyl%20plank', label: 'LVP at Home Depot', kind: 'store' },
  ];
  p.extras = [
    { id: uid(), name: 'Flooring adhesive / tape', qty: 1, unit: 'roll', price: 12, category: 'Supplies', links: [] },
    { id: uid(), name: 'Undercut saw rental', qty: 1, unit: 'day', price: 35, category: 'Tools', links: [] },
  ];
}

/* ------------------------------------------------------------------ */
/* Woodworking projects                                                */
/* ------------------------------------------------------------------ */

export function defaultWoodSettings(): WoodSettings {
  return {
    units: 'imperial',
    kerf: 0.125,
    grid: 0.25,
    snap: true,
    showDims: true,
    layout: 'quad',
    activeView: '3d',
    currency: '$',
    taxPct: 0,
  };
}

export type WoodTemplate = 'blank' | 'bookshelf' | 'workbench' | 'planter';

export const WOOD_TEMPLATES: { id: WoodTemplate; name: string; hint: string }[] = [
  { id: 'blank', name: 'Blank', hint: 'Start from nothing.' },
  { id: 'bookshelf', name: 'Bookshelf', hint: '36" × 12" × 72", 3/4" plywood' },
  { id: 'workbench', name: 'Workbench', hint: '60" × 24", 2x4 frame, plywood top' },
  { id: 'planter', name: 'Raised garden bed', hint: '8 ft × 4 ft, 2x6 sides' },
];

export function newWoodProject(name: string, template: WoodTemplate = 'blank'): WoodProject {
  const stock = lumberCatalog();
  const byName = (n: string) => stock.find((s) => s.name === n)!;
  const p: WoodProject = {
    id: uid(14),
    kind: 'wood',
    version: 1,
    name,
    createdAt: now(),
    updatedAt: now(),
    settings: defaultWoodSettings(),
    parts: [],
    stock,
    extras: [],
    links: [],
    notes: '',
    purchased: {},
  };
  const part = (n: string, s: WoodStock, size: [number, number, number], pos: [number, number, number], extra: Partial<WoodPart> = {}): WoodPart => ({
    id: uid(),
    name: n,
    stockId: s.id,
    size: { x: size[0], y: size[1], z: size[2] },
    pos: { x: pos[0], y: pos[1], z: pos[2] },
    rot: { x: 0, y: 0, z: 0 },
    ...extra,
  });
  if (template === 'bookshelf') {
    const ply = byName('Plywood 3/4"');
    const back = byName('Plywood 1/4"');
    const kick = byName('1x4');
    const t = ply.thickness;
    const W = 36;
    const D = 11.25;
    const H = 72;
    const inner = W - 2 * t;
    p.parts = [
      part('Left side', ply, [t, D, H], [0, 0, 0]),
      part('Right side', ply, [t, D, H], [W - t, 0, 0]),
      part('Bottom', ply, [inner, D, t], [t, 0, 3.5]),
      part('Top', ply, [inner, D, t], [t, 0, H - t]),
      part('Shelf 1', ply, [inner, D - 0.25, t], [t, 0, 3.5 + 17]),
      part('Shelf 2', ply, [inner, D - 0.25, t], [t, 0, 3.5 + 34]),
      part('Shelf 3', ply, [inner, D - 0.25, t], [t, 0, 3.5 + 51]),
      part('Toe kick', kick, [inner, 0.75, 3.5], [t, 0.5, 0]),
      part('Back', back, [W, back.thickness, H], [0, D, 0]),
    ];
    p.extras = [
      { id: uid(), name: 'Wood glue', qty: 1, unit: 'bottle', price: 6, category: 'Hardware', links: [] },
      { id: uid(), name: '1-1/4" pocket screws', qty: 1, unit: 'box', price: 9, category: 'Hardware', links: [] },
      { id: uid(), name: 'Iron-on edge banding', qty: 1, unit: 'roll', price: 12, category: 'Finish', links: [] },
    ];
    p.links = [{ id: uid(), url: 'https://www.youtube.com/results?search_query=diy+plywood+bookshelf', label: 'DIY plywood bookshelf (YouTube search)', kind: 'video' }];
  } else if (template === 'workbench') {
    const s = byName('2x4');
    const ply = byName('Plywood 3/4"');
    const W = 60;
    const D = 24;
    const topT = ply.thickness;
    const legH = 36 - topT;
    const a = 3.5;
    const b = 1.5;
    p.parts = [
      part('Leg FL', s, [a, b, legH], [0, 0, 0]),
      part('Leg FR', s, [a, b, legH], [W - a, 0, 0]),
      part('Leg BL', s, [a, b, legH], [0, D - b, 0]),
      part('Leg BR', s, [a, b, legH], [W - a, D - b, 0]),
      part('Top apron front', s, [W - 2 * a, b, a], [a, 0, legH - a]),
      part('Top apron back', s, [W - 2 * a, b, a], [a, D - b, legH - a]),
      part('Top apron left', s, [b, D - 2 * b, a], [0, b, legH - a]),
      part('Top apron right', s, [b, D - 2 * b, a], [W - b, b, legH - a]),
      part('Shelf apron front', s, [W - 2 * a, b, a], [a, 0, 6]),
      part('Shelf apron back', s, [W - 2 * a, b, a], [a, D - b, 6]),
      part('Top', ply, [W, D, topT], [0, 0, legH]),
      part('Shelf', ply, [W - 2 * a, D - 2 * b, topT], [a, b, 6 + a]),
    ];
    p.extras = [{ id: uid(), name: '2-1/2" construction screws', qty: 1, unit: 'box', price: 11, category: 'Hardware', links: [] }];
  } else if (template === 'planter') {
    const s = byName('2x6');
    const post = byName('2x2');
    const L = 96;
    const D = 48;
    const h = 5.5;
    const t = 1.5;
    p.parts = [
      part('Side 1 lower', s, [L, t, h], [0, 0, 0]),
      part('Side 1 upper', s, [L, t, h], [0, 0, h]),
      part('Side 2 lower', s, [L, t, h], [0, D - t, 0]),
      part('Side 2 upper', s, [L, t, h], [0, D - t, h]),
      part('End 1 lower', s, [t, D - 2 * t, h], [0, t, 0]),
      part('End 1 upper', s, [t, D - 2 * t, h], [0, t, h]),
      part('End 2 lower', s, [t, D - 2 * t, h], [L - t, t, 0]),
      part('End 2 upper', s, [t, D - 2 * t, h], [L - t, t, h]),
      part('Corner post 1', post, [1.5, 1.5, 2 * h], [t, t, 0]),
      part('Corner post 2', post, [1.5, 1.5, 2 * h], [L - t - 1.5, t, 0]),
      part('Corner post 3', post, [1.5, 1.5, 2 * h], [t, D - t - 1.5, 0]),
      part('Corner post 4', post, [1.5, 1.5, 2 * h], [L - t - 1.5, D - t - 1.5, 0]),
    ];
    p.extras = [{ id: uid(), name: '3" exterior screws', qty: 1, unit: 'box', price: 12, category: 'Hardware', links: [] }];
  }
  return p;
}
