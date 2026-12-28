import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Landmark, Box, RotateCcw } from 'lucide-react';
import type {
  AsehDataset,
  SelectedEntity,
  UserPerspective,
} from '../types/commons';
import { buildUniverseLayout } from '../data/universeLayout';
import type { UniverseLayers } from './ScientificUniverse';

interface UniverseFallback2DProps {
  dataset: AsehDataset;
  layers: UniverseLayers;
  onToggleLayer: (k: keyof UniverseLayers) => void;
  onSelectEntity: (e: SelectedEntity) => void;
  onLaunchPerspective: (p: UserPerspective) => void;
  onSwitchTo3D: () => void;
  webglSupported: boolean;
}

export const UniverseFallback2D: React.FC<UniverseFallback2DProps> = ({
  dataset,
  layers,
  onToggleLayer,
  onSelectEntity,
  onLaunchPerspective,
  onSwitchTo3D,
  webglSupported,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layout = useMemo(() => buildUniverseLayout(dataset), [dataset]);
  const [cam, setCam] = useState({ x: 0, y: 0, zoom: 3.4 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number; moved: boolean }>({
    active: false, sx: 0, sy: 0, ox: 0, oy: 0, moved: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#060A13';
    ctx.fillRect(0, 0, w, h);

    const project = (p: { x: number; y: number; z: number }) => ({
      sx: w / 2 + (p.x - cam.x) * cam.zoom,
      sy: h / 2 + (p.z - cam.y) * cam.zoom,
    });

    // Subtle funding links
    if (layers.funders && layers.projects) {
      ctx.strokeStyle = 'rgba(155, 130, 72, 0.14)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (const e of layout.edges.funding.slice(0, 1800)) {
        const a = project(e.from);
        const b = project(e.to);
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
      }
      ctx.stroke();
    }

    if (layers.projects) {
      ctx.fillStyle = 'rgba(84, 166, 255, 0.72)';
      for (const p of layout.projects) {
        const { sx, sy } = project(p.pos);
        ctx.fillRect(sx - 1.1, sy - 1.1, 2.2, 2.2);
      }
    }

    if (layers.scientists) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.75)';
      for (const s of layout.scientists) {
        const { sx, sy } = project(s.pos);
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      }
    }

    if (layers.institutions) {
      ctx.fillStyle = 'rgba(155, 135, 216, 0.72)';
      for (const o of layout.institutions) {
        const { sx, sy } = project(o.pos);
        ctx.beginPath();
        ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (layers.opportunities) {
      ctx.fillStyle = 'rgba(245, 179, 66, 0.85)';
      for (const op of layout.opportunities) {
        const { sx, sy } = project(op.pos);
        ctx.beginPath();
        ctx.arc(sx, sy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (layers.funders) {
      for (const f of layout.funders) {
        const { sx, sy } = project(f.pos);
        ctx.fillStyle = '#D4AF37';
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2.6, f.size * 2.1), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cluster labels
    ctx.font = '12px Fraunces, Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(220, 231, 247, 0.82)';
    for (const c of layout.clusters) {
      const { sx, sy } = project(c.center);
      ctx.fillText(c.label, sx, sy - 18);
    }
  }, [cam, layers, layout]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.moved) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    let best: { dist: number; ent: SelectedEntity } | null = null;
    const check = (list: typeof layout.funders) => {
      for (const item of list) {
        const sx = w / 2 + (item.pos.x - cam.x) * cam.zoom;
        const sy = h / 2 + (item.pos.z - cam.y) * cam.zoom;
        const d = Math.hypot(mx - sx, my - sy);
        if (d < 10 && (!best || d < best.dist)) {
          best = { dist: d, ent: item.entity };
        }
      }
    };
    if (layers.funders) check(layout.funders);
    if (layers.opportunities) check(layout.opportunities);
    if (layers.projects) check(layout.projects);
    if (best) onSelectEntity((best as any).ent);
  };

  return (
    <div className="relative w-full h-full min-h-[calc(100vh-56px)] bg-[#060A13] overflow-hidden text-[#E7ECF2]">
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y, moved: false };
        }}
        onMouseMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.sx;
          const dy = e.clientY - dragRef.current.sy;
          if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
          setCam((c) => ({ ...c, x: dragRef.current.ox - dx / c.zoom, y: dragRef.current.oy - dy / c.zoom }));
        }}
        onMouseUp={() => { dragRef.current.active = false; }}
        onWheel={(e) => {
          e.preventDefault();
          setCam((c) => ({ ...c, zoom: Math.max(1.2, Math.min(18, c.zoom * (e.deltaY > 0 ? 0.9 : 1.1))) }));
        }}
        onClick={handleClick}
      />

      <div className="pointer-events-none absolute top-4 left-5">
        <div className="font-serif text-2xl font-medium">The Scientific Universe (2D Projection)</div>
        <div className="font-mono text-[10.5px] text-[#8EA2BF] mt-0.5 tabular-nums">
          {layout.funders.length} funders · {layout.projects.length.toLocaleString('en-US')} projects · {layout.scientists.length.toLocaleString('en-US')} scientists · Scroll to zoom, drag to pan
        </div>
      </div>

      <div className="absolute left-1/2 -translate-x-1/2 bottom-4 w-[min(900px,95vw)] rounded-lg bg-[#0A111E]/95 border border-[#243248] px-3.5 py-2.5 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onLaunchPerspective('scientist')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#10B981] text-[#042318] text-xs font-semibold"
            >
              <Compass className="w-3.5 h-3.5" /> For Scientists
            </button>
            <button
              type="button"
              onClick={() => onLaunchPerspective('funder')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#D4AF37] text-[#1A1303] text-xs font-semibold"
            >
              <Landmark className="w-3.5 h-3.5" /> For Funders
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCam({ x: 0, y: 0, zoom: 3.4 })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-md border border-[#29384F] text-[#C3D1E3]"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
            {webglSupported && (
              <button
                type="button"
                onClick={onSwitchTo3D}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-mono rounded-md border border-[#3B5275] text-[#F1F5F9]"
              >
                <Box className="w-3 h-3" /> 3D View
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1B2639]">
          {(['funders', 'projects', 'scientists', 'institutions', 'opportunities'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onToggleLayer(k)}
              className={`px-2.5 py-1 text-[11px] rounded border capitalize ${
                layers[k] ? 'bg-[#17243A] border-[#3B5275] text-white' : 'border-[#1E2B3E] text-[#788EA9]'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
