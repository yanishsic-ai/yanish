import type { RouteResult } from './routing';

/** Shared map state (pins + vehicle route) used by the small minimap and the full map. */

export interface Pin {
  id: number;
  name: string;
  x: number;
  z: number;
  color: string;
}

export interface ActiveRoute {
  from: { x: number; z: number; label: string };
  to: { x: number; z: number; label: string };
  result: RouteResult;
}

const STORE_KEY = 'village-map-pins-v1';
export const PIN_COLORS = ['#ff4d4d', '#ffb020', '#3ddc84', '#38bdf8', '#c084fc', '#f472b6'];

let pins: Pin[] = [];
let route: ActiveRoute | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

try {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw) {
    pins = JSON.parse(raw) as Pin[];
    nextId = pins.reduce((m, p) => Math.max(m, p.id), 0) + 1;
  }
} catch {
  /* storage unavailable: pins live only for this session */
}

const emit = () => listeners.forEach((l) => l());
const save = () => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(pins));
  } catch {
    /* ignore */
  }
};

export const mapState = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  getPins: () => pins,
  getRoute: () => route,
  addPin(x: number, z: number, name?: string): Pin {
    const pin: Pin = { id: nextId++, name: name || `Pin ${pins.length + 1}`, x, z, color: PIN_COLORS[pins.length % PIN_COLORS.length] };
    pins = [...pins, pin];
    save();
    emit();
    return pin;
  },
  renamePin(id: number, name: string) {
    pins = pins.map((p) => (p.id === id ? { ...p, name } : p));
    save();
    emit();
  },
  removePin(id: number) {
    pins = pins.filter((p) => p.id !== id);
    save();
    emit();
  },
  clearPins() {
    pins = [];
    save();
    emit();
  },
  setRoute(r: ActiveRoute | null) {
    route = r;
    emit();
  },
};