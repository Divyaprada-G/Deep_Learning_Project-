export interface RoadCorridorDef {
  id: string;
  name: string;
  junctionId: string;
  city: 'Bengaluru' | 'Delhi' | 'Mumbai';
  state: 'Karnataka' | 'Delhi' | 'Maharashtra';
  region: 'SOUTH' | 'NORTH' | 'WEST';
  loadBias: number;
  coords: Array<[number, number]>;
}

export interface JunctionGeoDef {
  junctionId: string;
  name: string;
  city: 'Bengaluru' | 'Delhi' | 'Mumbai';
  state: 'Karnataka' | 'Delhi' | 'Maharashtra';
  region: 'SOUTH' | 'NORTH' | 'WEST';
  lat: number;
  lon: number;
  zoom: number;
  corridorSummary: string;
}

export const JUNCTION_GEO_DEFS: JunctionGeoDef[] = [
  {
    junctionId: 'BLR-CORR-01',
    name: 'MG Road – Silk Board Hub',
    city: 'Bengaluru',
    state: 'Karnataka',
    region: 'SOUTH',
    lat: 12.9716,
    lon: 77.5946,
    zoom: 12,
    corridorSummary: 'Hosur Rd · Bellary Rd · Old Airport Rd · ORR',
  },
  {
    junctionId: 'DEL-CORR-01',
    name: 'Connaught Place – Ring Rd Hub',
    city: 'Delhi',
    state: 'Delhi',
    region: 'NORTH',
    lat: 28.6315,
    lon: 77.2167,
    zoom: 12,
    corridorSummary: 'Aurobindo Marg · Ring Rd · NH-48 Dwarka Link',
  },
  {
    junctionId: 'MUM-CORR-01',
    name: 'BKC – Western Express Hub',
    city: 'Mumbai',
    state: 'Maharashtra',
    region: 'WEST',
    lat: 19.076,
    lon: 72.8777,
    zoom: 12,
    corridorSummary: 'Western Express Hwy · Marine Dr · Sea Link',
  },
];

export const ROAD_CORRIDORS: RoadCorridorDef[] = [
  // Bengaluru
  {
    id: 'blr-hosur',
    name: 'Hosur Rd (Silk Board – MG Road)',
    junctionId: 'BLR-CORR-01',
    city: 'Bengaluru',
    state: 'Karnataka',
    region: 'SOUTH',
    loadBias: 1.12,
    coords: [
      [12.9172, 77.6228],
      [12.9279, 77.6185],
      [12.938, 77.6135],
      [12.9502, 77.6068],
      [12.9615, 77.6008],
      [12.9716, 77.5946],
    ],
  },
  {
    id: 'blr-bellary',
    name: 'Bellary Rd (MG Road – Hebbal)',
    junctionId: 'BLR-CORR-01',
    city: 'Bengaluru',
    state: 'Karnataka',
    region: 'SOUTH',
    loadBias: 0.96,
    coords: [
      [12.9716, 77.5946],
      [12.9825, 77.5928],
      [12.9942, 77.5895],
      [13.0085, 77.589],
      [13.022, 77.5918],
      [13.0358, 77.597],
    ],
  },
  {
    id: 'blr-airport',
    name: 'Old Airport Rd (Marathahalli – MG Road)',
    junctionId: 'BLR-CORR-01',
    city: 'Bengaluru',
    state: 'Karnataka',
    region: 'SOUTH',
    loadBias: 1.05,
    coords: [
      [12.9562, 77.7019],
      [12.9588, 77.678],
      [12.9602, 77.6565],
      [12.9635, 77.638],
      [12.9682, 77.618],
      [12.9716, 77.5946],
    ],
  },
  {
    id: 'blr-orr',
    name: 'Outer Ring Rd (Silk Board – Marathahalli)',
    junctionId: 'BLR-CORR-01',
    city: 'Bengaluru',
    state: 'Karnataka',
    region: 'SOUTH',
    loadBias: 1.18,
    coords: [
      [12.9172, 77.6228],
      [12.9225, 77.651],
      [12.9288, 77.6745],
      [12.9395, 77.6915],
      [12.9562, 77.7019],
    ],
  },

  // Delhi
  {
    id: 'del-aurobindo',
    name: 'Aurobindo Marg (AIIMS – Connaught Place)',
    junctionId: 'DEL-CORR-01',
    city: 'Delhi',
    state: 'Delhi',
    region: 'NORTH',
    loadBias: 1.02,
    coords: [
      [28.5672, 77.21],
      [28.5835, 77.2125],
      [28.6005, 77.2145],
      [28.6155, 77.216],
      [28.6315, 77.2167],
    ],
  },
  {
    id: 'del-ring-north',
    name: 'Ring Rd North (CP – Kashmere Gate)',
    junctionId: 'DEL-CORR-01',
    city: 'Delhi',
    state: 'Delhi',
    region: 'NORTH',
    loadBias: 1.1,
    coords: [
      [28.6315, 77.2167],
      [28.6425, 77.221],
      [28.654, 77.2248],
      [28.6692, 77.229],
    ],
  },
  {
    id: 'del-nh48',
    name: 'NH-48 (Dwarka Link – Connaught Place)',
    junctionId: 'DEL-CORR-01',
    city: 'Delhi',
    state: 'Delhi',
    region: 'NORTH',
    loadBias: 0.94,
    coords: [
      [28.5921, 77.046],
      [28.6025, 77.0885],
      [28.6139, 77.135],
      [28.6225, 77.1765],
      [28.6315, 77.2167],
    ],
  },
  {
    id: 'del-mg-ring',
    name: 'Mahatma Gandhi Ring Rd (AIIMS – ITO)',
    junctionId: 'DEL-CORR-01',
    city: 'Delhi',
    state: 'Delhi',
    region: 'NORTH',
    loadBias: 1.08,
    coords: [
      [28.5672, 77.21],
      [28.578, 77.235],
      [28.5985, 77.2485],
      [28.6285, 77.242],
    ],
  },

  // Mumbai
  {
    id: 'mum-marine-dadar',
    name: 'Dr Annie Besant Rd (Colaba – Dadar TT)',
    junctionId: 'MUM-CORR-01',
    city: 'Mumbai',
    state: 'Maharashtra',
    region: 'WEST',
    loadBias: 1.0,
    coords: [
      [18.922, 72.8347],
      [18.9435, 72.8235],
      [18.972, 72.821],
      [18.9985, 72.8295],
      [19.0178, 72.8478],
    ],
  },
  {
    id: 'mum-bkc',
    name: 'BKC – Sion – Kurla Arterial',
    junctionId: 'MUM-CORR-01',
    city: 'Mumbai',
    state: 'Maharashtra',
    region: 'WEST',
    loadBias: 1.14,
    coords: [
      [19.0178, 72.8478],
      [19.0385, 72.859],
      [19.0544, 72.8655],
      [19.066, 72.8705],
      [19.076, 72.8777],
    ],
  },
  {
    id: 'mum-weh',
    name: 'Western Express Hwy (Bandra – Goregaon)',
    junctionId: 'MUM-CORR-01',
    city: 'Mumbai',
    state: 'Maharashtra',
    region: 'WEST',
    loadBias: 1.16,
    coords: [
      [19.0544, 72.8405],
      [19.076, 72.852],
      [19.1015, 72.8548],
      [19.128, 72.8542],
      [19.1663, 72.8526],
    ],
  },
  {
    id: 'mum-sealink',
    name: 'Bandra–Worli Sea Link Corridor',
    junctionId: 'MUM-CORR-01',
    city: 'Mumbai',
    state: 'Maharashtra',
    region: 'WEST',
    loadBias: 0.85,
    coords: [
      [18.9985, 72.8165],
      [19.0245, 72.816],
      [19.0465, 72.8285],
      [19.0544, 72.8405],
    ],
  },
];

// Simplified India coastline polygon for local vector GIS fallback
export const INDIA_OUTLINE_COORDS: Array<[number, number]> = [
  [23.5, 68.2],
  [21.5, 69.5],
  [20.2, 72.7],
  [19.0, 72.8],
  [16.0, 73.5],
  [13.0, 74.8],
  [8.1, 77.5],
  [10.2, 79.8],
  [13.1, 80.3],
  [16.5, 82.2],
  [20.5, 86.9],
  [22.0, 88.8],
  [26.5, 89.8],
  [27.8, 88.2],
  [27.5, 84.5],
  [29.5, 80.5],
  [32.5, 77.2],
  [34.2, 74.8],
  [31.5, 74.5],
  [28.0, 70.5],
  [24.5, 68.8],
  [23.5, 68.2],
];

export function interpolateCorridorPoint(
  coords: Array<[number, number]>,
  t: number
): { lat: number; lon: number; bearingDeg: number } {
  const clamped = Math.max(0, Math.min(1, t));
  const segCount = Math.max(1, coords.length - 1);
  const scaled = clamped * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const [lat1, lon1] = coords[idx];
  const [lat2, lon2] = coords[idx + 1] ?? coords[idx];

  const lat = lat1 + (lat2 - lat1) * localT;
  const lon = lon1 + (lon2 - lon1) * localT;
  const angleRad = Math.atan2(lon2 - lon1, lat2 - lat1);
  const bearingDeg = ((angleRad * 180) / Math.PI + 360) % 360;
  return { lat, lon, bearingDeg };
}
