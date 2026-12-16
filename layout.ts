// World layout: 500m x 500m, centred on the origin. +X east, +Z south, +Y up.
// North (-Z) is the high mountain country; the existing Bamboo Forest sits in the south-west
// and is the gateway into the new mountain region.

export const WORLD = 500;
export const HALF = WORLD / 2;

export type PeakType = 'sharp' | 'dome' | 'round' | 'mesa' | 'ridge';
export interface Peak {
  id: string;
  name: string;
  type: PeakType;
  x: number;
  z: number;
  x2?: number;
  z2?: number;
  h: number;
  r: number;
  seed: number;
}

export const PEAKS: Peak[] = [
  { id: 'aiguille', name: 'Aiguille Blanche', type: 'sharp', x: 40, z: -205, h: 190, r: 94, seed: 1 },
  { id: 'granite', name: 'Granite Dome', type: 'dome', x: -118, z: -158, h: 140, r: 90, seed: 2 },
  { id: 'twinhorn', name: 'Twin Horn', type: 'sharp', x: 188, z: -146, h: 168, r: 84, seed: 3 },
  { id: 'greengiant', name: 'Green Giant', type: 'round', x: -208, z: -30, h: 120, r: 94, seed: 4 },
  { id: 'whale', name: 'The Whale', type: 'round', x: 218, z: 122, h: 104, r: 84, seed: 5 },
  { id: 'mesa', name: 'Cliff Mesa', type: 'mesa', x: 150, z: 212, h: 64, r: 54, seed: 6 },
  { id: 'sawridge', name: 'Saw Ridge', type: 'ridge', x: 70, z: -276, x2: 240, z2: -268, h: 130, r: 48, seed: 7 },
  { id: 'westwall', name: 'West Wall', type: 'ridge', x: -242, z: 70, x2: -246, z2: -130, h: 96, r: 42, seed: 8 },
  { id: 'passw', name: 'Pass Gate West', type: 'ridge', x: 94, z: -176, x2: 96, z2: -128, h: 62, r: 24, seed: 10 },
  { id: 'passe', name: 'Pass Gate East', type: 'ridge', x: 146, z: -178, x2: 150, z2: -126, h: 70, r: 26, seed: 11 },
  { id: 'knoll', name: 'Pine Knoll', type: 'round', x: -38, z: -88, h: 46, r: 42, seed: 9 },
];

/**
 * Abandoned Village (second map): a 400 x 400 m plot out on the western plain, placed where the pin was dropped on the map.
 * The centre is aligned to the 12.5 m distant-terrain grid so the plot's edge meets the surrounding terrain without cracks.
 */
export const ABANDONED = { x: -800, z: -212.5, half: 200 };

/** River Village region: a 1200 x 1200 m world joined to the mountain's southern (+Z) edge. Filled in by Engine. */
export const VILLAGE = { ox: 0, oy: 0, oz: HALF + 600, half: 600 };

/**
 * Shared beach profile. Every shore of the island (north, east, west and the village's southern coast) uses the same
 * cross-section: plain -> dune / berm -> long gently sloping beach -> shallow turquoise water -> deep sea.
 * `s` is the distance in metres seaward of the point where the dunes begin. Heights are metres above sea level.
 */
export const SEA_LEVEL = -0.05;
/** metres from the core box where the dunes begin on the north / east / west shores */
export const BEACH_START = 330;
/** village-local z where the dunes begin on the southern coast (village-local z runs -600..600) */
export const BEACH_LOCAL_Z = 440;
export const BEACH_KNOTS: [number, number][] = [
  [0, 2.65],
  [30, 1.4],
  [110, 0],
  [190, -2],
  [270, -5.5],
  [400, -14],
  [800, -18],
];
/** height above sea level of the beach cross-section at `s` metres seaward of the dune line */
export function beachRel(s: number): number {
  const k = BEACH_KNOTS;
  if (s <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (s <= k[i][0]) {
      const t = (s - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
      return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t;
    }
  }
  return k[k.length - 1][1];
}

export const BAMBOO = { x: -128, z: 158, inner: 62, outer: 150 };

export interface WaterfallDef {
  id: string;
  name: string;
  x: number;
  z: number;
  dx: number;
  dz: number;
  drop: number;
  flowHW: number; // half width of the water sheet
  maskHW: number; // half width of the carved cliff amphitheatre
}
export const WATERFALLS: WaterfallDef[] = [
  { id: 'w1', name: 'Aiguille Falls', x: 22, z: -168, dx: 0.04, dz: 1, drop: 74, flowHW: 8.5, maskHW: 30 },
  { id: 'w2', name: 'Granite Falls', x: -74, z: -176, dx: 0.6, dz: 0.8, drop: 44, flowHW: 4.2, maskHW: 17 },
  { id: 'w3', name: 'Twin Horn Cascade', x: 182, z: -54, dx: -0.97, dz: 0.24, drop: 22, flowHW: 3.2, maskHW: 12 },
];

/**
 * Aiguille Falls site (frame of the first waterfall: s along the flow, t across it): the plunge pool at the foot of the fall
 * with its water level `wl`, and the flat viewing terrace with the seating on the pool's east bank.
 */
export const FALLS_SITE = {
  wl: 48.05,
  pool: { s: 21, t: 4, rs: 6.5, rt: 11 },
  plaza: { s: 32, t: 10, r: 6, y: 49.2 },
};

export type RoadKind = 'asphalt' | 'dirt' | 'trail';
export interface RoadDef {
  id: string;
  name: string;
  category: string;
  kind: RoadKind;
  width: number;
  fall: number; // embankment / cut blend distance
  pts: [number, number][];
  noGuard?: boolean;
  existing?: boolean;
  platformEnd?: boolean;
  closed?: boolean;
  switchback?: {
    from: [number, number];
    to: [number, number];
    legs: number;
    legLen: number;
    turnR: number;
    flip?: boolean;
  };
}

export const ROADS: RoadDef[] = [
  {
    id: 'ex_west',
    name: 'Existing Road West',
    category: 'Existing network',
    kind: 'asphalt',
    width: 6.5,
    fall: 6,
    existing: true,
    pts: [
      [-250, 178],
      [-205, 154],
      [-160, 162],
      [-118, 150],
      [-76, 128],
      [-40, 100],
    ],
  },
  {
    id: 'ex_south',
    name: 'Existing Road South',
    category: 'Existing network',
    kind: 'asphalt',
    width: 6.5,
    fall: 6,
    existing: true,
    pts: [
      [-4, 250],
      [-10, 222],
      [-28, 196],
      [-52, 150],
      [-40, 100],
    ],
  },
  {
    id: 'main_a',
    name: 'Main Mountain Road',
    category: 'A. Main mountain road',
    kind: 'asphalt',
    width: 8,
    fall: 6.5,
    pts: [
      [-40, 100],
      [-5, 76],
      [22, 40],
      [20, -10],
      [44, -50],
      [84, -76],
      [102, -108],
      [110, -140],
      [122, -168],
      [134, -188],
    ],
  },
  {
    id: 'main_b'
    ,name: 'Pass & Cliffside Road',
    category: 'F. Mountain pass / C. Cliffside',
    kind: 'asphalt',
    width: 7.5,
    fall: 4.5,
    platformEnd: true,
    pts: [
      [134, -188],
      [150, -206],
      [172, -214],
      [196, -212],
    ],
  },
  {
    id: 'main_c',
    name: 'East Valley Road',
    category: 'D. Valley road',
    kind: 'asphalt',
    width: 7.5,
    fall: 6,
    pts: [
      [84, -76],
      [118, -62],
      [152, -50],
      [186, -32],
      [206, 4],
      [184, 38],
      [152, 62],
      [122, 92],
      [90, 126],
      [58, 164],
      [20, 196],
      [-28, 196],
    ],
  },
  {
    id: 'hair_green',
    name: 'Green Giant Switchbacks',
    category: 'B. Hairpin road',
    kind: 'asphalt',
    width: 6,
    fall: 5,
    platformEnd: true,
    pts: [],
    switchback: { from: [-110, 12], to: [-190, -14], legs: 8, legLen: 50, turnR: 8, flip: true },
  },
  {
    id: 'valley_w',
    name: 'Riverside Valley Road',
    category: 'D. Valley road / G. Scenic',
    kind: 'asphalt',
    width: 6.5,
    fall: 6,
    platformEnd: true,
    pts: [
      [-76, 128],
      [-98, 98],
      [-112, 58],
      [-110, 10],
      [-92, -28],
      [-76, -60],
      [-66, -98],
      [-62, -128],
    ],
  },
  {
    id: 'forest_1',
    name: 'Pine Forest Road',
    category: 'E. Forest road',
    kind: 'dirt',
    width: 4.6,
    fall: 4,
    noGuard: true,
    pts: [
      [20, -10],
      [-8, -26],
      [-30, -48],
      [-52, -60],
      [-76, -60],
    ],
  },
  {
    id: 'view_1',
    name: 'Falls Viewpoint Road',
    category: 'G. Scenic viewpoint road',
    kind: 'dirt',
    width: 4.4,
    fall: 4,
    platformEnd: true,
    pts: [
      [84, -76],
      [72, -100],
      [58, -122],
      [46, -136],
    ],
  },
  {
    id: 'trail_1',
    name: 'Falls Trail',
    category: 'E. Forest trail',
    kind: 'trail',
    width: 1.9,
    fall: 2.4,
    noGuard: true,
    pts: [
      [46, -136],
      [34, -128],
      [18, -120],
      [2, -106],
      [-14, -92],
      [-24, -74],
      [-30, -50],
    ],
  },
  {
    id: 'trail_2',
    name: 'Bamboo Trail',
    category: 'E. Forest trail',
    kind: 'trail',
    width: 2,
    fall: 2.4,
    noGuard: true,
    pts: [
      [-118, 150],
      [-132, 176],
      [-150, 190],
      [-178, 196],
      [-204, 214],
    ],
  },
  {
    id: 'trail_3',
    name: 'Bamboo to Valley Trail',
    category: 'Integration trail',
    kind: 'trail',
    width: 2,
    fall: 2.4,
    noGuard: true,
    pts: [
      [-112, 58],
      [-134, 88],
      [-152, 118],
      [-142, 140],
      [-118, 150],
    ],
  },
];

export interface RiverDef {
  id: string;
  name: string;
  hw: number;
  depth: number;
  pts: [number, number][];
  joinTo?: string;
  pools?: { t: number; r: number }[];
  poolStart?: number;
}
export const RIVERS: RiverDef[] = [
  {
    id: 'river',
    name: 'Aiguille River',
    hw: 5.2,
    depth: 1.5,
    poolStart: 0,
    pts: [
      [22, -127],
      [27, -100],
      [10, -70],
      [4, -42],
      [-6, -6],
      [-22, 30],
      [-48, 72],
      [-66, 110],
      [-72, 148],
      [-92, 190],
      [-92, 222],
      [-86, 252],
    ],
    pools: [
      { t: 0.3, r: 5 },
      { t: 0.55, r: 6 },
      { t: 0.8, r: 5 },
    ],
  },
  {
    id: 'stream_w2',
    name: 'Granite Brook',
    hw: 2.3,
    depth: 0.9,
    joinTo: 'river',
    pts: [
      [-56, -146],
      [-36, -132],
      [-10, -120],
      [14, -110],
      [28, -100],
    ],
  },
  {
    id: 'stream_w3',
    name: 'Twin Horn Brook',
    hw: 2.6,
    depth: 1,
    joinTo: 'river',
    pts: [
      [158, -48],
      [128, -38],
      [96, -26],
      [64, -14],
      [34, -4],
      [4, -6],
    ],
  },
];

// seeds for trickle streams running down steep rock faces (follow terrain gradient)
export const TRICKLES: [number, number][] = [
  [160, -168],
  [-168, -62],
  [96, -196],
  [212, -76],
  [-150, -96],
];

export interface ViewPoint {
  name: string;
  pos: [number, number, number]; // y is offset above ground
  look: [number, number, number];
}
export const VIEWS: ViewPoint[] = [
  { name: 'Waterfall Vista', pos: [60, 14, -112], look: [22, 64, -178] },
  { name: 'Valley Panorama', pos: [-28, 50, 60], look: [20, 70, -150] },
  { name: 'Mountain Pass', pos: [112, 12, -128], look: [170, 70, -220] },
  { name: 'Cliffside Road', pos: [240, 10, -110], look: [150, 50, -100] },
  { name: 'Bamboo Gate', pos: [-100, 7, 140], look: [-30, 40, 40] },
  { name: 'Whale Summit', pos: [196, 30, 108], look: [30, 60, -100] },
];