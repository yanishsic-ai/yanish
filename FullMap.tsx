import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Engine } from '../world/Engine';
import { getPlaces } from '../world/places';
import { findRoute } from '../world/routing';
import { mapState } from '../world/mapState';
import { KIND_COLOR, MH, MPP, MW, MX0, MZ0, drawBase, px, pz } from './mapBase';

type Tool = 'browse' | 'pin' | 'route';
interface View {
  s: number; // screen px per map px
  ox: number;
  oy: number;
}

const MAX_SCALE = 7;
const DRIVE_KMH = 30;
const toWorldX = (u: number) => u * MPP + MX0;
const toWorldZ = (v: number) => v * MPP + MZ0;

function fmtDist(m: number) {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
}
function fmtTime(m: number) {
  const min = m / ((DRIVE_KMH * 1000) / 60);
  return min < 1 ? '< 1 min' : `${Math.round(min)} min`;
}

/** Full-screen map: pan, zoom, drop pins, and draw a driving route along the roads. */
export function FullMap({ engine, onClose }: { engine: Engine; onClose: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const places = getPlaces();
  const pins = useSyncExternalStore(mapState.subscribe, mapState.getPins);
  const route = useSyncExternalStore(mapState.subscribe, mapState.getRoute);

  const [tool, setTool] = useState<Tool>('browse');
  const [fromMe, setFromMe] = useState(true);
  const [pendingA, setPendingA] = useState<{ x: number; z: number } | null>(null);
  const [query, setQuery] = useState('');
  const [selPlace, setSelPlace] = useState<number | null>(null);
  const [selPin, setSelPin] = useState<number | null>(null);
  const [tab, setTab] = useState<'pins' | 'places'>('pins');
  const [zoomPct, setZoomPct] = useState(100);

  const view = useRef<View>({ s: 1, ox: 0, oy: 0 });
  const fit = useRef(1);
  const size = useRef({ w: 1, h: 1, dpr: 1 });
  const live = useRef({ tool, fromMe, pendingA, selPlace, selPin, query });
  live.current = { tool, fromMe, pendingA, selPlace, selPin, query };

  const q = query.trim().toLowerCase();
  const matches = q ? places.filter((p) => p.name.toLowerCase().includes(q) || String(p.n) === q) : places;

  // ------------------------------------------------------------ view helpers
  const clampView = () => {
    const v = view.current;
    const { w, h } = size.current;
    v.s = Math.max(fit.current, Math.min(MAX_SCALE, v.s));
    const mw = MW * v.s;
    const mh = MH * v.s;
    // the map may be dragged a little past its edge (sea colour shows there), so it never feels stuck
    const mx = w * 0.35;
    const my = h * 0.35;
    v.ox = mw <= w ? (w - mw) / 2 : Math.min(mx, Math.max(w - mw - mx, v.ox));
    v.oy = mh <= h ? (h - mh) / 2 : Math.min(my, Math.max(h - mh - my, v.oy));
  };
  const zoomAt = (cx: number, cy: number, factor: number) => {
    const v = view.current;
    const ns = Math.max(fit.current, Math.min(MAX_SCALE, v.s * factor));
    const k = ns / v.s;
    v.ox = cx - (cx - v.ox) * k;
    v.oy = cy - (cy - v.oy) * k;
    v.s = ns;
    clampView();
    setZoomPct(Math.round((v.s / fit.current) * 100));
  };
  const centerOn = (x: number, z: number, scale?: number) => {
    const v = view.current;
    const { w, h } = size.current;
    if (scale) v.s = Math.max(fit.current, Math.min(MAX_SCALE, scale));
    v.ox = w / 2 - px(x) * v.s;
    v.oy = h / 2 - pz(z) * v.s;
    clampView();
    setZoomPct(Math.round((v.s / fit.current) * 100));
  };
  const fitAll = () => {
    view.current.s = fit.current;
    clampView();
    setZoomPct(100);
  };

  // ------------------------------------------------------------ routing
  const driveTo = (to: { x: number; z: number; label: string }, from?: { x: number; z: number; label: string }) => {
    const me = engine.camera.position;
    const a = from ?? { x: me.x, z: me.z, label: 'My location' };
    const result = findRoute(a.x, a.z, to.x, to.z);
    mapState.setRoute({ from: a, to, result });
    setPendingA(null);
    // frame the whole route
    const xs = result.pts.map((p) => px(p[0]));
    const zs = result.pts.map((p) => pz(p[1]));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const { w, h } = size.current;
    const s = Math.min(w / (x1 - x0 + 80), h / (z1 - z0 + 80));
    view.current.s = Math.max(fit.current, Math.min(MAX_SCALE, s));
    centerOn(toWorldX((x0 + x1) / 2), toWorldZ((z0 + z1) / 2));
  };

  // ------------------------------------------------------------ canvas setup + draw loop
  useEffect(() => {
    const el = wrap.current!;
    const canvas = cvs.current!;
    const ctx = canvas.getContext('2d')!;
    const base = drawBase();
    let first = true;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      size.current = { w, h, dpr };
      fit.current = Math.min(w / MW, h / MH);
      if (first) {
        view.current.s = fit.current;
        first = false;
        const me = engine.camera.position;
        centerOn(me.x, me.z, fit.current * 1.6);
      }
      clampView();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const { w, h, dpr } = size.current;
      const v = view.current;
      const L = live.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#1b4a66';
      ctx.fillRect(0, 0, w, h);

      // --- map layer (map-pixel space)
      ctx.save();
      ctx.translate(v.ox, v.oy);
      ctx.scale(v.s, v.s);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(base, 0, 0);

      const r = mapState.getRoute();
      if (r) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        const path = () => {
          ctx.beginPath();
          r.result.pts.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
        };
        path();
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineWidth = 7 / v.s + 1;
        ctx.stroke();
        path();
        ctx.strokeStyle = '#2f7bff';
        ctx.lineWidth = 4.5 / v.s + 0.6;
        ctx.stroke();
        // moving chevrons = direction of travel
        path();
        ctx.setLineDash([2 / v.s + 0.5, 9 / v.s + 1.5]);
        ctx.lineDashOffset = -(now / 1000) * (14 / v.s);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 2 / v.s + 0.3;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      // --- screen layer (constant-size icons and text)
      const sx = (x: number) => v.ox + px(x) * v.s;
      const sy = (z: number) => v.oy + pz(z) * v.s;
      const pulse = 0.5 + 0.5 * Math.sin(now / 180);
      ctx.textBaseline = 'middle';

      // places
      const showNames = v.s >= fit.current * 1.5;
      for (const p of places) {
        const x = sx(p.x), y = sy(p.z);
        if (x < -40 || y < -20 || x > w + 40 || y > h + 20) continue;
        const isSel = L.selPlace === p.n;
        const isHit = !!L.query.trim() && p.name.toLowerCase().includes(L.query.trim().toLowerCase());
        if (isSel || isHit) {
          ctx.strokeStyle = isSel ? '#fff' : '#ffe27a';
          ctx.lineWidth = isSel ? 3 : 2;
          ctx.beginPath();
          ctx.arc(x, y, (isSel ? 16 : 13) + pulse * 6, 0, 7);
          ctx.stroke();
        }
        ctx.fillStyle = KIND_COLOR[p.kind];
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#000';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(p.n), x, y + 0.5);
        if (showNames || isSel || isHit) {
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'left';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.strokeText(p.name, x + 12, y);
          ctx.fillStyle = '#fff';
          ctx.fillText(p.name, x + 12, y);
        }
      }

      // route endpoints
      if (r) {
        const flag = (x: number, z: number, col: string, txt: string) => {
          const X = sx(x), Y = sy(z);
          ctx.fillStyle = col;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(X, Y, 9, 0, 7);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(txt, X, Y + 0.5);
        };
        flag(r.from.x, r.from.z, '#22c55e', 'A');
        flag(r.to.x, r.to.z, '#ef4444', 'B');
      }
      if (L.pendingA) {
        ctx.fillStyle = '#22c55e';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sx(L.pendingA.x), sy(L.pendingA.z), 9, 0, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('A', sx(L.pendingA.x), sy(L.pendingA.z) + 0.5);
      }

      // pins (teardrop)
      for (const pin of mapState.getPins()) {
        const X = sx(pin.x), Y = sy(pin.z);
        if (X < -30 || Y < -30 || X > w + 30 || Y > h + 30) continue;
        const sel = L.selPin === pin.id;
        ctx.fillStyle = pin.color;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = sel ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.bezierCurveTo(X - 13, Y - 14, X - 9, Y - 28, X, Y - 28);
        ctx.bezierCurveTo(X + 9, Y - 28, X + 13, Y - 14, X, Y);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(X, Y - 19, 3.2, 0, 7);
        ctx.fill();
        if (sel || showNames) {
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'left';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.strokeText(pin.name, X + 12, Y - 20);
          ctx.fillStyle = '#fff';
          ctx.fillText(pin.name, X + 12, Y - 20);
        }
      }

      // me
      const me = engine.camera.position;
      ctx.save();
      ctx.translate(sx(me.x), sy(me.z));
      ctx.rotate(-engine.rig.getState().yaw);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 38, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
      ctx.fill();
      ctx.fillStyle = '#ff3c3c';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(8, 9);
      ctx.lineTo(0, 5);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // scale bar
      const metres = [20, 50, 100, 200, 500, 1000].find((m) => (m / MPP) * v.s >= 70) ?? 1000;
      const bar = (metres / MPP) * v.s;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(10, h - 30, bar + 20, 22);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(20, h - 15);
      ctx.lineTo(20 + bar, h - 15);
      ctx.moveTo(20, h - 20);
      ctx.lineTo(20, h - 12);
      ctx.moveTo(20 + bar, h - 20);
      ctx.lineTo(20 + bar, h - 12);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(fmtDist(metres), 24, h - 23);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  // ------------------------------------------------------------ pointer input
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: 0, startX: 0, startY: 0, lastDist: 0, lastMidX: 0, lastMidY: 0 });

  const local = (e: { clientX: number; clientY: number }) => {
    const r = cvs.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    cvs.current!.setPointerCapture(e.pointerId);
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    const g = gesture.current;
    if (ptrs.current.size === 1) {
      g.moved = 0;
      g.startX = p.x;
      g.startY = p.y;
    } else if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      g.lastDist = Math.hypot(a.x - b.x, a.y - b.y);
      g.lastMidX = (a.x + b.x) / 2;
      g.lastMidY = (a.y + b.y) / 2;
      g.moved = 99;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    const g = gesture.current;
    const v = view.current;
    if (ptrs.current.size === 1) {
      g.moved = Math.max(g.moved, Math.hypot(p.x - g.startX, p.y - g.startY));
      if (g.moved > 4) {
        v.ox += p.x - prev.x;
        v.oy += p.y - prev.y;
        clampView();
      }
    } else if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      v.ox += mx - g.lastMidX;
      v.oy += my - g.lastMidY;
      if (g.lastDist > 0) zoomAt(mx, my, dist / g.lastDist);
      g.lastDist = dist;
      g.lastMidX = mx;
      g.lastMidY = my;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const wasSingle = ptrs.current.size === 1;
    const p = local(e);
    ptrs.current.delete(e.pointerId);
    if (wasSingle && gesture.current.moved <= 4 && e.type === 'pointerup') handleClick(p.x, p.y);
  };

  const onWheel = (e: React.WheelEvent) => {
    const p = local(e);
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
  };

  const handleClick = (cx: number, cy: number) => {
    const v = view.current;
    const wx = toWorldX((cx - v.ox) / v.s);
    const wz = toWorldZ((cy - v.oy) / v.s);
    const L = live.current;

    // hit-test pins (teardrop is drawn above the point)
    for (const pin of mapState.getPins()) {
      const X = v.ox + px(pin.x) * v.s;
      const Y = v.oy + pz(pin.z) * v.s;
      if (Math.abs(cx - X) < 12 && cy > Y - 30 && cy < Y + 4) {
        setSelPin(pin.id);
        setSelPlace(null);
        setTab('pins');
        if (L.tool === 'route') driveTo({ x: pin.x, z: pin.z, label: pin.name });
        return;
      }
    }
    // hit-test places
    for (const p of places) {
      const X = v.ox + px(p.x) * v.s;
      const Y = v.oy + pz(p.z) * v.s;
      if (Math.hypot(cx - X, cy - Y) < 11) {
        setSelPlace(p.n);
        setSelPin(null);
        if (L.tool === 'route') driveTo({ x: p.x, z: p.z, label: p.name });
        return;
      }
    }
    if (L.tool === 'pin') {
      const pin = mapState.addPin(wx, wz);
      setSelPin(pin.id);
      setTab('pins');
    } else if (L.tool === 'route') {
      if (L.fromMe) driveTo({ x: wx, z: wz, label: 'Destination' });
      else if (!L.pendingA) setPendingA({ x: wx, z: wz });
      else driveTo({ x: wx, z: wz, label: 'Destination' }, { x: L.pendingA.x, z: L.pendingA.z, label: 'Start' });
    } else {
      setSelPin(null);
      setSelPlace(null);
    }
  };

  const useTool = (t: Tool) => {
    setTool(t);
    setPendingA(null);
  };

  // ------------------------------------------------------------ UI
  const tb = (active: boolean) =>
    `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${active ? 'border-emerald-300/80 bg-emerald-400/30 text-white' : 'border-white/15 bg-white/5 text-white/80 hover:bg-white/15'}`;
  const round = 'flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-black/60 text-lg font-bold text-white backdrop-blur hover:bg-white/20';

  const hint =
    tool === 'pin'
      ? 'Tap the map to drop a pin'
      : tool === 'route'
        ? fromMe
          ? 'Tap a destination (or any pin / place) — route starts at your location'
          : pendingA
            ? 'Now tap the destination (B)'
            : 'Tap the starting point (A)'
        : 'Drag to move · scroll / pinch to zoom';

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-black/80 backdrop-blur-sm md:flex-row" onClick={onClose}>
      <div className="relative min-h-0 flex-1 p-2" onClick={(e) => e.stopPropagation()}>
        <div ref={wrap} className="relative h-full w-full overflow-hidden rounded-xl border border-white/15 bg-[#1b4a66]">
          <canvas
            ref={cvs}
            className="absolute inset-0 h-full w-full touch-none"
            style={{ cursor: tool === 'browse' ? 'grab' : 'crosshair' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
          />

          {/* tools */}
          <div className="absolute left-2 top-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-black/55 p-1.5 backdrop-blur">
            <button className={tb(tool === 'browse')} onClick={() => useTool('browse')}>✋ Move</button>
            <button className={tb(tool === 'pin')} onClick={() => useTool('pin')}>📍 Pin</button>
            <button className={tb(tool === 'route')} onClick={() => useTool('route')}>🚗 Route</button>
            {tool === 'route' && (
              <label className="flex items-center gap-1 px-1 text-[11px] text-white/80">
                <input type="checkbox" checked={fromMe} onChange={(e) => { setFromMe(e.target.checked); setPendingA(null); }} />
                Start from my location
              </label>
            )}
          </div>
          <div className="pointer-events-none absolute left-2 top-14 rounded-md bg-black/55 px-2 py-1 text-[11px] text-white/85">{hint}</div>

          {/* zoom buttons */}
          <div className="absolute right-2 top-2 flex flex-col gap-1.5">
            <button className={round} title="Zoom in" onClick={() => zoomAt(size.current.w / 2, size.current.h / 2, 1.6)}>+</button>
            <button className={round} title="Zoom out" onClick={() => zoomAt(size.current.w / 2, size.current.h / 2, 1 / 1.6)}>−</button>
            <button className={round} title="Show whole map" onClick={fitAll}>⤢</button>
            <button className={round} title="Centre on me" onClick={() => centerOn(engine.camera.position.x, engine.camera.position.z, Math.max(view.current.s, fit.current * 2))}>◎</button>
            <div className="rounded-md bg-black/55 px-1 py-0.5 text-center text-[10px] text-white/70">{zoomPct}%</div>
          </div>

          {/* route summary */}
          {route && (
            <div className="absolute bottom-10 left-2 right-2 mx-auto max-w-md rounded-xl border border-white/20 bg-black/70 p-3 text-sm backdrop-blur">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 truncate">
                  <span className="mr-1 rounded bg-emerald-500 px-1.5 text-xs font-bold">A</span>{route.from.label}
                  <span className="mx-1.5 text-white/50">→</span>
                  <span className="mr-1 rounded bg-red-500 px-1.5 text-xs font-bold">B</span>{route.to.label}
                </div>
                <button className="shrink-0 rounded bg-white/15 px-2 py-0.5 text-xs hover:bg-white/25" onClick={() => mapState.setRoute(null)}>Clear</button>
              </div>
              {route.result.unreachable ? (
                <div className="mt-1 text-xs text-amber-300">No connected road found — showing a straight line ({fmtDist(route.result.offLen)}).</div>
              ) : (
                <div className="mt-1 text-xs text-white/80">
                  🚗 {fmtDist(route.result.roadLen + route.result.offLen)} · about {fmtTime(route.result.roadLen + route.result.offLen)} at {DRIVE_KMH} km/h
                  {route.result.offLen > 15 && <span className="text-white/50"> · incl. {fmtDist(route.result.offLen)} off-road to reach the road</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* sidebar */}
      <div className="flex max-h-[42vh] min-h-0 w-full flex-col border-white/15 bg-black/60 p-3 text-sm md:max-h-none md:w-80 md:border-l" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex gap-1.5">
            <button className={tb(tab === 'pins')} onClick={() => setTab('pins')}>📍 My pins ({pins.length})</button>
            <button className={tb(tab === 'places')} onClick={() => setTab('places')}>Places ({places.length})</button>
          </div>
          <button className="rounded bg-white/15 px-2 py-0.5 text-xs hover:bg-white/25" onClick={onClose}>Close (Esc)</button>
        </div>

        {tab === 'pins' ? (
          <div className="min-h-0 flex-1 overflow-auto">
            {pins.length === 0 && <div className="px-1 py-2 text-white/60">No pins yet. Choose <b>📍 Pin</b> and tap the map.</div>}
            {pins.map((p) => (
              <div key={p.id} className={`mb-1 flex items-center gap-1.5 rounded px-1 py-1 ${selPin === p.id ? 'bg-white/20' : 'hover:bg-white/10'}`}>
                <button className="h-4 w-4 shrink-0 rounded-full border border-white" style={{ background: p.color }} title="Show on map" onClick={() => { setSelPin(p.id); centerOn(p.x, p.z, Math.max(view.current.s, fit.current * 2.5)); }} />
                <input
                  value={p.name}
                  onChange={(e) => mapState.renamePin(p.id, e.target.value)}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm text-white outline-none focus:border-white/30 focus:bg-white/10"
                />
                <button className="rounded bg-sky-500/30 px-1.5 py-0.5 text-xs hover:bg-sky-500/50" title="Drive here from my location" onClick={() => driveTo({ x: p.x, z: p.z, label: p.name })}>🚗 Go</button>
                <button className="rounded bg-white/10 px-1.5 py-0.5 text-xs hover:bg-red-500/50" title="Delete pin" onClick={() => mapState.removePin(p.id)}>✕</button>
              </div>
            ))}
            {pins.length > 1 && (
              <button className="mt-1 text-xs text-white/50 underline hover:text-white" onClick={() => mapState.clearPins()}>Delete all pins</button>
            )}
          </div>
        ) : (
          <>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search places…"
              className="mb-2 w-full rounded-md border border-white/20 bg-white/10 px-2 py-1.5 text-sm text-white outline-none placeholder:text-white/40 focus:border-emerald-300/70"
            />
            <div className="min-h-0 flex-1 overflow-auto">
              {matches.map((p) => (
                <div key={p.n} className={`flex items-center gap-1.5 rounded px-1 py-1 ${selPlace === p.n ? 'bg-white/20' : 'hover:bg-white/10'}`}>
                  <button
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => { setSelPlace(p.n); centerOn(p.x, p.z, Math.max(view.current.s, fit.current * 2.5)); }}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-black" style={{ background: KIND_COLOR[p.kind] }}>{p.n}</span>
                    <span className="truncate">{p.name}</span>
                  </button>
                  <button className="rounded bg-sky-500/30 px-1.5 py-0.5 text-xs hover:bg-sky-500/50" title="Drive here from my location" onClick={() => driveTo({ x: p.x, z: p.z, label: p.name })}>🚗</button>
                </div>
              ))}
              {matches.length === 0 && <div className="px-1 py-2 text-white/60">No place found</div>}
            </div>
          </>
        )}
        <div className="mt-2 text-[11px] text-white/55">Pins are saved in this browser. Routes follow the roads (asphalt first, then dirt tracks).</div>
      </div>
    </div>
  );
}