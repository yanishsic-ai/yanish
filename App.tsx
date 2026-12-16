import { useEffect, useReducer, useRef, useState } from 'react';
import * as THREE from 'three';
import { Engine } from './world/Engine';
import { VIEWS } from './world/layout';
import { groundY } from './world/terrainField';
import Minimap, { FullMap } from './ui/Minimap';

declare global {
  interface Window {
    __engine?: Engine;
    __ready?: boolean;
    __setView?: (x: number, h: number, z: number, lx: number, ly: number, lz: number) => void;
  }
}

const Btn = ({ children, onClick, active, className = '' }: { children: React.ReactNode; onClick: () => void; active?: boolean; className?: string }) => (
  <button
    onClick={onClick}
    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${active ? 'border-emerald-300/80 bg-emerald-400/25 text-white' : 'border-white/15 bg-white/5 text-white/80 hover:bg-white/15'} ${className}`}
  >
    {children}
  </button>
);

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const showMapRef = useRef(false);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [progress, setProgress] = useState({ p: 0, label: 'Starting' });
  const [error, setError] = useState<string | null>(null);
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [showUI, setShowUI] = useState(true);
  const [showMap, setShowMap] = useState(false);
  showMapRef.current = showMap;
  const [paused, setPausedState] = useState(false);
  const setPause = (v: boolean) => {
    setPausedState(v);
    engineRef.current?.setPaused(v);
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const e = new Engine(canvas);
    let alive = true;
    e.init((p, label) => alive && setProgress({ p, label }))
      .then(() => {
        if (!alive) return;
        window.__engine = e;
        window.__setView = (x, h, z, lx, ly, lz) => e.rig.setView(new THREE.Vector3(x, groundY(x, z) + h, z), new THREE.Vector3(lx, ly, lz));
        e.rig.onChange = () => force();
        e.onStats = () => force();
        e.start();
        engineRef.current = e;
        setEngine(e);
        window.__ready = true;
      })
      .catch((err) => {
        console.error(err);
        setError(String(err?.stack ?? err));
      });
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.tagName === 'INPUT') return;
      if (ev.key.toLowerCase() === 'h') setShowUI((v) => !v);
      if (ev.key.toLowerCase() === 'p') setShowMap((v) => !v);
      if (ev.key === 'Escape') {
        if (showMapRef.current) setShowMap(false);
        else setPause(!engineRef.current?.paused);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
      e.dispose();
    };
  }, []);

  const st = engine?.rig.getState();

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-900 text-white" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" />

      {!engine && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-b from-[#0d1b24] via-[#12303a] to-[#1d4a3d]">
          <div className="mb-2 text-xs uppercase tracking-[0.4em] text-emerald-200/70">500 m × 500 m open world</div>
          <h1 className="mb-8 text-center text-3xl font-light tracking-wide md:text-5xl">Massive Mountain Ranges</h1>
          <div className="h-1.5 w-72 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-300 to-sky-300 transition-all duration-500" style={{ width: `${progress.p * 100}%` }} />
          </div>
          <div className="mt-4 text-sm text-white/70">{error ? 'Something went wrong' : progress.label}…</div>
          {error && <pre className="mt-4 max-h-60 max-w-3xl overflow-auto rounded bg-black/50 p-3 text-xs text-red-300">{error}</pre>}
        </div>
      )}

      {engine && showMap && <FullMap engine={engine} onClose={() => setShowMap(false)} />}

      {/* game screen: only the map */}
      {engine && showUI && !paused && (
        <div className="absolute right-4 top-4 rounded-xl border border-white/15 bg-black/35 p-2 backdrop-blur-md">
          <Minimap engine={engine} onOpen={() => setShowMap(true)} />
        </div>
      )}

      {/* side pause switch */}
      {engine && !showMap && (
        <button
          onClick={() => setPause(!paused)}
          aria-label={paused ? 'Resume' : 'Pause'}
          className="absolute left-0 top-1/2 z-40 flex h-16 w-9 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-white/20 bg-black/45 text-lg text-white/90 backdrop-blur-md transition hover:bg-black/65"
        >
          {paused ? '▶' : '⏸'}
        </button>
      )}

      {/* pause panel: all the control buttons live here */}
      {engine && paused && !showMap && (
        <div className="absolute inset-y-0 left-9 z-30 flex w-72 flex-col gap-4 overflow-y-auto border-r border-white/15 bg-black/60 p-4 backdrop-blur-md">
          <div>
            <div className="text-[10px] uppercase tracking-[0.35em] text-emerald-200/80">Paused</div>
            <div className="text-xl font-light">Massive Mountain Ranges</div>
          </div>
          <Btn className="py-2 text-sm" onClick={() => setPause(false)}>
            ▶ Resume
          </Btn>
          <Btn className="py-2 text-sm" onClick={() => setShowMap(true)}>
            Open full map
          </Btn>
          <div>
            <div className="mb-1.5 text-[10px] uppercase tracking-widest text-white/50">Cinematic cuts</div>
            <div className="flex flex-wrap gap-1.5">
              {VIEWS.map((v, i) => (
                <Btn
                  key={v.name}
                  onClick={() => {
                    setPause(false);
                    engine.flyToView(i);
                  }}
                >
                  {v.name}
                </Btn>
              ))}
              <Btn
                active={st!.touring}
                onClick={() => {
                  setPause(false);
                  engine.rig.setTour(!st!.touring);
                }}
              >
                {st!.touring ? '■ Stop tour' : '▶ Auto tour'}
              </Btn>
            </div>
          </div>
          <div className="text-[11px] leading-5 text-white/75">
            <div className="mb-0.5 font-semibold text-white/90">{st!.mode === 'fly' ? 'Free-fly camera' : 'Orbit camera'}</div>
            <div>
              <b>W A S D</b> move · <b>Q / E</b> down / up · <b>Shift</b> boost
            </div>
            <div>
              <b>Drag</b> look · <b>Wheel</b> zoom
            </div>
            <div>
              <b>M</b> fly/orbit · <b>G</b> ground-follow · <b>R</b> auto-orbit · <b>T</b> tour · <b>P</b> map · <b>Esc</b> pause
            </div>
          </div>
        </div>
      )}
    </div>
  );
}