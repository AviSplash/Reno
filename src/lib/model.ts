// Core data model. All lengths are stored in inches; the UI converts for display.

export type Units = 'imperial' | 'metric';

export interface Vec {
  x: number;
  y: number;
}

export type LinkKind = 'video' | 'guide' | 'store' | 'other';

export interface Link {
  id: string;
  url: string;
  label: string;
  kind?: LinkKind;
}

/* ------------------------------------------------------------------ */
/* Flooring                                                            */
/* ------------------------------------------------------------------ */

export type FlooringType = 'plank' | 'tile' | 'sheet';

export type PatternId =
  | 'stagger' // realistic plank layout: offcut from one row starts the next
  | 'brick' // 1/2 offset
  | 'third' // 1/3 offset
  | 'stack' // aligned grid
  | 'herringbone';

export type AccessoryBasis = 'area' | 'perimeter' | 'doorway' | 'fixed';

export interface Accessory {
  id: string;
  name: string;
  basis: AccessoryBasis;
  /** area: sq ft covered by one unit; perimeter: linear ft per unit; doorway/fixed: units each */
  perUnit: number;
  unitName: string;
  price: number;
  links: Link[];
}

export interface FlooringMaterial {
  id: string;
  name: string;
  type: FlooringType;
  /** piece length (along the long side), inches. For sheet goods: max roll length */
  length: number;
  /** piece width, inches. For sheet goods: roll width */
  width: number;
  thickness?: number;
  /** grout joint / gap between pieces, inches */
  grout: number;
  piecesPerBox: number;
  price: number;
  priceUnit: 'box' | 'sqft' | 'piece';
  /** extra % to order on top of the counted layout pieces */
  overagePct: number;
  color: string;
  brand?: string;
  sku?: string;
  notes?: string;
  links: Link[];
  accessories: Accessory[];
}

export interface FlooringPlan {
  materialId: string;
  pattern: PatternId;
  /** pattern rotation in degrees (0 = planks run left-right) */
  angle: number;
  /** shifts the pattern origin, inches (along / across the pieces) */
  offsetU: number;
  offsetV: number;
  /** expansion gap left at walls, inches */
  gap: number;
  /** minimum distance between end joints in neighbouring rows (stagger pattern) */
  minStagger: number;
  /** shortest piece allowed at row ends (stagger pattern) */
  minPiece: number;
  /** centre rows so the first and last row have the same width */
  balanceRows: boolean;
  showNumbers: boolean;
}

/* ------------------------------------------------------------------ */
/* Trim and paint                                                      */
/* ------------------------------------------------------------------ */

export type TrimKind =
  | 'baseboard'
  | 'shoe'
  | 'quarter-round'
  | 'crown'
  | 'chair-rail'
  | 'casing'
  | 'other';

export interface TrimMaterial {
  id: string;
  name: string;
  kind: TrimKind;
  stickLength: number;
  /** profile height / casing width, inches */
  height: number;
  price: number; // per stick
  overagePct: number;
  color: string;
  links: Link[];
  notes?: string;
}

export interface RoomTrim {
  trimId: string;
  /** edge indexes of the room polygon that get no trim */
  excludeEdges: number[];
  /** subtract door/opening widths (baseboard, shoe). Crown runs over doors. */
  skipDoors: boolean;
}

export interface PaintMaterial {
  id: string;
  name: string;
  /** sq ft per gallon */
  coverage: number;
  price: number; // per gallon
  color: string;
  sheen?: string;
  links: Link[];
}

export interface RoomPaint {
  paintId: string;
  walls: boolean;
  ceiling: boolean;
  ceilingPaintId?: string;
  coats: number;
}

/* ------------------------------------------------------------------ */
/* Plan elements                                                       */
/* ------------------------------------------------------------------ */

export interface Room {
  id: string;
  name: string;
  points: Vec[];
  locked?: boolean;
  hidden?: boolean;
  color?: string;
  ceilingHeight?: number;
  flooring?: FlooringPlan | null;
  trims: RoomTrim[];
  paint?: RoomPaint | null;
  notes?: string;
  links?: Link[];
}

export interface Wall {
  id: string;
  a: Vec;
  b: Vec;
  thickness: number;
  locked?: boolean;
  hidden?: boolean;
  notes?: string;
}

export type OpeningType = 'door' | 'double-door' | 'slider' | 'pocket' | 'window' | 'opening';

export interface OpeningHost {
  kind: 'room' | 'wall';
  id: string;
  /** edge index for rooms */
  edge: number;
}

export interface Opening {
  id: string;
  type: OpeningType;
  host: OpeningHost;
  /** distance from edge start to the opening centre, inches */
  t: number;
  width: number;
  height: number;
  sill?: number;
  /** swing to the left (inside) side of the edge or the right side */
  flipSide?: boolean;
  /** hinge at the end of the edge instead of the start */
  flipHinge?: boolean;
  locked?: boolean;
  hidden?: boolean;
  notes?: string;
  casingId?: string;
  casingSides?: 0 | 1 | 2;
}

export interface Item {
  id: string;
  type: string; // furniture catalog key
  name: string;
  x: number; // centre
  y: number;
  w: number; // width (left-right in local coords)
  d: number; // depth
  h: number; // height (info only in 2D)
  rotation: number; // degrees
  mirror?: boolean;
  color?: string;
  locked?: boolean;
  hidden?: boolean;
  notes?: string;
  showNote?: boolean;
  links?: Link[];
  price?: number;
  /** include in shopping list */
  buy?: boolean;
}

export interface Note {
  id: string;
  x: number;
  y: number;
  text: string;
  color?: string;
  locked?: boolean;
  hidden?: boolean;
}

export interface Dimension {
  id: string;
  a: Vec;
  b: Vec;
  /** perpendicular offset of the dimension line, inches */
  offset: number;
  locked?: boolean;
  hidden?: boolean;
}

export interface ExtraItem {
  id: string;
  name: string;
  qty: number;
  unit: string;
  price: number; // per unit
  category: string;
  links: Link[];
  notes?: string;
}

export interface PlanSettings {
  units: Units;
  gridSize: number;
  snap: boolean;
  wallThickness: number;
  ceilingHeight: number;
  theme: 'paper' | 'blueprint';
  show: {
    grid: boolean;
    dims: boolean;
    flooring: boolean;
    trim: boolean;
    items: boolean;
    notes: boolean;
    areas: boolean;
    openings: boolean;
  };
  lock: {
    rooms: boolean; // rooms + walls
    openings: boolean;
    items: boolean;
    notes: boolean;
  };
  currency: string;
  taxPct: number;
}

export interface FloorPlanProject {
  id: string;
  kind: 'floorplan';
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: PlanSettings;
  rooms: Room[];
  walls: Wall[];
  openings: Opening[];
  items: Item[];
  notes: Note[];
  dimensions: Dimension[];
  materials: FlooringMaterial[];
  trims: TrimMaterial[];
  paints: PaintMaterial[];
  extras: ExtraItem[];
  links: Link[];
  purchased: Record<string, boolean>;
  description?: string;
}

/* ------------------------------------------------------------------ */
/* Woodworking / DIY                                                   */
/* ------------------------------------------------------------------ */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type WoodStockKind = 'board' | 'sheet';

export interface WoodStock {
  id: string;
  name: string;
  kind: WoodStockKind;
  thickness: number;
  width: number;
  length: number;
  price: number; // per board / sheet
  color: string;
  links: Link[];
  notes?: string;
}

export interface WoodPart {
  id: string;
  name: string;
  stockId: string;
  /** size along local x (width), y (depth), z (height) */
  size: Vec3;
  /** min corner of the un-rotated box, world coords (x right, y back, z up) */
  pos: Vec3;
  /** rotation in degrees about the box centre (applied x, then y, then z) */
  rot: Vec3;
  color?: string;
  locked?: boolean;
  hidden?: boolean;
  notes?: string;
  /** grain must run along the part's length (no rotation when packing sheets) */
  grain?: boolean;
}

export type WoodViewId = 'top' | 'front' | 'side' | 'back' | 'left' | 'bottom' | '3d' | '3d-back';
export type WoodFifthView = '3d-back' | 'back' | 'left' | 'bottom';

export interface WoodSettings {
  units: Units;
  kerf: number;
  grid: number;
  snap: boolean;
  showDims: boolean;
  layout: 'quad' | 'single';
  activeView: WoodViewId;
  /** show a 5th view (beside the four) that looks at the other side of the project */
  fifth?: boolean;
  /** what the 5th view shows; defaults to '3d-back' */
  fifthView?: WoodFifthView;
  currency: string;
  taxPct: number;
}

export interface WoodProject {
  id: string;
  kind: 'wood';
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: WoodSettings;
  parts: WoodPart[];
  stock: WoodStock[];
  extras: ExtraItem[];
  links: Link[];
  notes: string;
  purchased: Record<string, boolean>;
  description?: string;
}

export type AnyProject = FloorPlanProject | WoodProject;

export interface ProjectMeta {
  id: string;
  kind: AnyProject['kind'];
  name: string;
  updatedAt: string;
  createdAt: string;
  summary?: string;
  /** small SVG path for a thumbnail, in a 0..100 box */
  thumb?: string;
}

/** User's personal library, shared across projects. */
export interface Library {
  materials: FlooringMaterial[];
  trims: TrimMaterial[];
  paints: PaintMaterial[];
  stock: WoodStock[];
  items: Omit<Item, 'id' | 'x' | 'y' | 'rotation'>[];
  links: Link[];
}
