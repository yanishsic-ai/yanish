import { useEffect, useRef } from 'react';
import type { Engine } from '../world/Engine';
import { getPlaces } from '../world/places';
import { mapState } from '../world/mapState';
import { VIEW, drawBase, px, pz } from './mapBase';

export { FullMap } from './FullMap';

export default function Minimap({ engine, onOpen }: { engine: Engine; onOpen: () => void }) {
  const view = useRef<HTMLCanvasElement>(null);

  // the map scrolls with the player: the arrow stays centred and the land moves underneath
  useEffect(() => {
    const ctx = view.current!.getContext('2d')!;
    const base = drawBase();
    const id = window.setInterval(() => {
      const p = engine.camera.position;
      const yaw = engine.rig.getState().yaw;
      const ox = VIEW / 2 - px(p.x);
      const oy = VIEW / 2 - pz(p.z);
      ctx.fillStyle = '#1b4a66';
      ctx.fillRect(0, 0, VIEW, VIEW);
      ctx.drawImage(base, ox, oy);

      // vehicle route
      const route = mapState.getRoute();
      if (route) {
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        route.result.pts.forEach(([x, z], i) => (i ? ctx.lineTo(ox + px(x), oy + pz(z)) : ctx.moveTo(ox + px(x), oy + pz(z))));
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = '#2f7bff';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
      // pins
      for (const pin of mapState.getPins()) {
        const sx = ox + px(pin.x);
        const sy = oy + pz(pin.z);
        if (sx < -10 || sy < -10 || sx > VIEW + 10 || sy > VIEW + 10) continue;
        ctx.fillStyle = pin.color;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, 7);
        ctx.fill();
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(VIEW / 2, VIEW / 2);
      ctx.rotate(-yaw);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 34, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
      ctx.fill();
      ctx.fillStyle = '#ff5a3c';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, 5);
      ctx.lineTo(0, 2.5);
      ctx.lineTo(-4.5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // names of nearby places
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.fillStyle = '#fff';
      for (const pl of getPlaces()) {
        if (pl.kind === 'road' || pl.kind === 'river') continue;
        const sx = VIEW / 2 + px(pl.x) - px(p.x),
          sy = VIEW / 2 + pz(pl.z) - pz(p.z);
        if (sx < 8 || sy < 8 || sx > VIEW - 8 || sy > VIEW - 8) continue;
        ctx.strokeText(pl.name, sx, sy);
        ctx.fillText(pl.name, sx, sy);
      }
    }, 90);
    return () => window.clearInterval(id);
  }, [engine]);

  return (
    <div className="relative cursor-pointer select-none" style={{ width: 240, height: 240 }} onClick={onOpen} title="Click to open full map (P)">
      <canvas ref={view} width={VIEW} height={VIEW} className="absolute inset-0 h-full w-full rounded-lg" />
      <div className="pointer-events-none absolute left-1 top-0 text-xs font-bold text-white/90 drop-shadow">N</div>
    </div>
  );
}