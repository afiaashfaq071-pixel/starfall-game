/**
 * Modular building kit: a building is a plan made of parts (shop fronts, doors, windows, balconies, plain piers) that the renderer turns
 * into geometry. Plans are generated from a seeded random source so a street always looks the same, and a new plan is rejected when it
 * is too like the building next to it: neighbours differ in colour, height and at least three other choices.
 */
export type Part = 'window' | 'balcony' | 'door' | 'shop' | 'pier';

export interface BuildingPlan {
  /** Bays across the front. */
  bays: number;
  floors: number;
  wall: number;
  trim: number;
  accent: number;
  shutter: number;
  sign: number;
  door: number;
  /** 0 flat with a parapet, 1 gable, 2 shed, 3 hip. */
  roof: 0 | 1 | 2 | 3;
  /** A brick chimney on a pitched roof. */
  chimney: boolean;
  /** Rooftop water tanks on a flat roof (0 to 2), as on most hill-town buildings. */
  tanks: number;
  /** A stone plinth course along the foot of the front wall (houses). */
  plinth: boolean;
  roofColour: number;
  /** 0 square, 1 tall with shutters, 2 pointed arch, 3 wide double. */
  windowStyle: 0 | 1 | 2 | 3;
  /** 0 solid parapet, 1 posts and rail, 2 glass panel. */
  balconyStyle: 0 | 1 | 2;
  /** 0 glass shops, 1 arcade (arched openings), 2 roller shutters, 3 mixed. */
  groundStyle: 0 | 1 | 2 | 3;
  awning: boolean;
  /** 0 none, 1 a band at every floor, 2 a cornice at the top only. */
  cornice: 0 | 1 | 2;
  ground: Part[];
  /** One row per upper floor, bottom first. */
  upper: Part[][];
  house: boolean;
}

export const WALL_PALETTE = [0xe6e0d2, 0xd6bfae, 0xb8c4c2, 0xe3d3a8, 0xcfd6d9, 0xbcc7b0, 0xc9a98c, 0xd9d2c3, 0xa9b8c9, 0xe8c9c0, 0xc7c1a8, 0xf0ece0];
export const ROOF_PALETTE = [0x8a959a, 0x3f7a4a, 0x7a3b2e, 0x4c6a86, 0x9aa3a8, 0x6d5a48];
export const ACCENT_PALETTE = [0xb3262b, 0xf1f1ee, 0x2f6fb0, 0x2a7d4f, 0x1c8a8a, 0xd9812b];
export const SIGN_PALETTE = [0xf5f1e8, 0xf0c419, 0xc83030, 0x2a8a4c, 0x2f6fb0, 0xff8a1f];
const SHUTTER_PALETTE = [0x3f6a4a, 0x6b3b2a, 0x2f4f7a, 0x8a8a84];
const TRIM_PALETTE = [0xf3f0e8, 0xb9b3a8, 0x8f8a82];

type Rand = () => number;
const pick = <T>(r: Rand, a: readonly T[]): T => a[Math.floor(r() * a.length)];

function channelDist(a: number, b: number): number {
  return Math.abs((a >> 16) - (b >> 16)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255));
}

/** Number of design choices (other than wall colour) that differ between two plans. */
export function differences(a: BuildingPlan, b: BuildingPlan): number {
  let n = 0;
  if (a.floors !== b.floors) n++;
  if (a.roof !== b.roof) n++;
  if (a.windowStyle !== b.windowStyle) n++;
  if (a.balconyStyle !== b.balconyStyle) n++;
  if (a.groundStyle !== b.groundStyle) n++;
  if (a.cornice !== b.cornice) n++;
  if (a.accent !== b.accent) n++;
  if (a.sign !== b.sign) n++;
  return n;
}

/** Two neighbours may not match: clearly different wall colour, different height, and at least three more differences. */
export function distinctNeighbours(a: BuildingPlan, b: BuildingPlan): boolean {
  return channelDist(a.wall, b.wall) >= 40 && a.floors !== b.floors && differences(a, b) >= 4;
}

function makeRaw(r: Rand, width: number, floorsMin: number, floorsMax: number, house: boolean): Omit<BuildingPlan, 'chimney' | 'tanks' | 'plinth'> {
  const bays = Math.max(2, Math.round(width / 3.0));
  const floors = floorsMin + Math.floor(r() * (floorsMax - floorsMin + 1));
  const groundStyle = (house ? 3 : Math.floor(r() * 4)) as 0 | 1 | 2 | 3;
  const windowStyle = Math.floor(r() * 4) as 0 | 1 | 2 | 3;
  const doorBay = Math.floor(r() * bays);
  const ground: Part[] = [];
  for (let b = 0; b < bays; b++) {
    if (house) ground.push(b === doorBay ? 'door' : 'window');
    else if (groundStyle === 3) ground.push(b === doorBay ? 'door' : b % 2 === 0 ? 'shop' : 'window');
    else ground.push(b === doorBay && groundStyle !== 1 ? 'door' : 'shop');
  }
  const pattern = Math.floor(r() * 4);
  const upper: Part[][] = [];
  for (let f = 1; f < floors; f++) {
    const row: Part[] = [];
    for (let b = 0; b < bays; b++) {
      let p: Part = 'window';
      if (!house) {
        if (pattern === 1 && b % 2 === 1) p = 'balcony';
        else if (pattern === 2 && f < floors - 1) p = 'balcony';
        else if (pattern === 3 && b % 3 === 2) p = 'pier';
      }
      row.push(p);
    }
    upper.push(row);
  }
  return {
    bays,
    floors,
    wall: pick(r, WALL_PALETTE),
    trim: pick(r, TRIM_PALETTE),
    accent: pick(r, ACCENT_PALETTE),
    shutter: pick(r, SHUTTER_PALETTE),
    sign: pick(r, SIGN_PALETTE),
    door: pick(r, [0x4a3322, 0x2f3f4f, 0x5a2a22, 0x3a3a3a]),
    roof: (r() < 0.45 ? 0 : r() < 0.6 ? 1 : 2) as 0 | 1 | 2,
    roofColour: pick(r, ROOF_PALETTE),
    windowStyle,
    balconyStyle: Math.floor(r() * 3) as 0 | 1 | 2,
    groundStyle,
    awning: !house && r() < 0.55,
    cornice: Math.floor(r() * 3) as 0 | 1 | 2,
    ground,
    upper,
    house,
  };
}

/**
 * Roof shape, chimney, tanks and plinth follow from a hash of the choices already drawn, so no extra random numbers are used and
 * every street keeps the colours and heights it had; houses favour hip and gable roofs, shops flat roofs with tanks.
 */
function make(r: Rand, width: number, floorsMin: number, floorsMax: number, house: boolean): BuildingPlan {
  const p = makeRaw(r, width, floorsMin, floorsMax, house);
  const h = (Math.imul(p.wall ^ Math.imul(p.roofColour, 31), 2654435761) ^ Math.imul(p.bays * 131 + p.floors * 17 + p.windowStyle * 7, 40503)) >>> 0;
  let roof: 0 | 1 | 2 | 3 = p.roof;
  if (house) {
    if (roof === 0) roof = h % 3 === 0 ? 3 : 1;
    else if (roof === 1 && h % 3 === 1) roof = 3;
  } else if (roof === 1 && h % 4 === 0) roof = 3;
  return { ...p, roof, chimney: roof !== 0 && roof !== 2 && (house || h % 5 === 0) && h % 2 === 0, tanks: roof === 0 ? 1 + (h % 2) : 0, plinth: house };
}

/**
 * Plan a building for a frontage `width` metres wide. `prev` is the building next to it along the street; the plan is redrawn until the pair
 * differs (a few tries; the last try is forced to differ in colour and height so the loop always ends well).
 */
export function planBuilding(r: Rand, width: number, prev: BuildingPlan | null, opts: { floorsMin: number; floorsMax: number; house?: boolean }): BuildingPlan {
  const house = opts.house === true;
  let best = make(r, width, opts.floorsMin, opts.floorsMax, house);
  if (!prev) return best;
  for (let i = 0; i < 40 && !distinctNeighbours(best, prev); i++) best = make(r, width, opts.floorsMin, opts.floorsMax, house);
  if (!distinctNeighbours(best, prev)) {
    // a narrow height range can make equal heights unavoidable; force the rest and shift the height by one where allowed
    const want = prev.floors < opts.floorsMax ? prev.floors + 1 : prev.floors - 1;
    best = make(r, width, want, want, house);
    for (let i = 0; i < 60 && !distinctNeighbours(best, prev); i++) best = make(r, width, want, want, house);
  }
  return best;
}
