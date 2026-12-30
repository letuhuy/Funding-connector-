import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SelectedEntity } from '../types/commons';
import {
  buildPublicationObservedEdges,
  type UniverseLayout,
  type UniverseNodeKind,
  type UniverseNodeRecord,
  type Vec3,
} from '../data/universeLayout';
import type { DisciplineId } from '../data/disciplines';
import type {
  MatchmakingEdge,
  SharedUniverseFocus,
  UniverseLayers,
} from './ScientificUniverse';
import type { NlSearchResult } from '../data/nlSearchEngine';
import { EntityShapeGlyph } from './EntityShapeGlyph';

interface UniverseFallback2DProps {
  layout: UniverseLayout;
  questionNodes: UniverseNodeRecord[];
  publicationNodes: UniverseNodeRecord[];
  matchmakingEdges: MatchmakingEdge[];
  layers: UniverseLayers;
  filterDiscipline: DisciplineId | null;
  hiddenDisciplines: Set<DisciplineId>;
  filterKind: UniverseNodeKind | null;
  nlResult: NlSearchResult | null;
  searchHideUnrelated: boolean;
  selectedEntityId: string | null;
  initialFocus: SharedUniverseFocus;
  onFocusChange: (focus: SharedUniverseFocus) => void;
  flyToCommand: { seq: number; pos: Vec3 } | null;
  resetCommand: number;
  onSelectEntity: (e: SelectedEntity) => void;
  reducedMotion: boolean;
  multidisciplinaryMode?: boolean;
}

/**
 * Deterministic community-relaxed 2D projection minimizing overlap inside each cluster
 * while preserving interdisciplinary bridges and matching the 3D spatial neighborhood!
 */
function computeRelaxed2DPositions(layout: UniverseLayout): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();

  // Base XZ projection (matches 3D top-down orientation for intuitive transitions)
  const addBase = (list: UniverseNodeRecord[]) => {
    for (const n of list) {
      map.set(n.id, { x: n.pos.x * 1.18, y: n.pos.z * 1.18 + n.pos.y * 0.14 });
    }
  };
  addBase(layout.funders);
  addBase(layout.projects);
  addBase(layout.scientists);
  addBase(layout.institutions);
  addBase(layout.opportunities);

  // Fast two-pass relaxation on prominent nodes (funders & orgs) so labels & stars breathe cleanly
  const hubs = [...layout.funders, ...layout.institutions.slice(0, 120)];
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < hubs.length; i++) {
      const a = map.get(hubs[i].id)!;
      const ra = Math.max(3.6, hubs[i].size * 2.8);
      for (let j = i + 1; j < hubs.length; j++) {
        const b = map.get(hubs[j].id)!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const minDist = ra + Math.max(3.2, hubs[j].size * 2.4);
        if (dist < minDist) {
          const push = (minDist - dist) * 0.35;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
  }
  return map;
}

export const UniverseFallback2D: React.FC<UniverseFallback2DProps> = ({
  layout,
  questionNodes,
  publicationNodes,
  matchmakingEdges,
  layers,
  filterDiscipline,
  hiddenDisciplines,
  filterKind,
  nlResult,
  searchHideUnrelated,
  selectedEntityId,
  initialFocus,
  onFocusChange,
  flyToCommand,
  resetCommand,
  onSelectEntity,
  reducedMotion,
  multidisciplinaryMode = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const relaxedPos = useMemo(() => computeRelaxed2DPositions(layout), [layout]);
  const nodeById = useMemo(() => {
    const m = new Map<string, UniverseNodeRecord>();
    for (const r of layout.funders) m.set(r.id, r);
    for (const r of layout.projects) m.set(r.id, r);
    for (const r of layout.scientists) m.set(r.id, r);
    for (const r of layout.institutions) m.set(r.id, r);
    for (const r of layout.opportunities) m.set(r.id, r);
    return m;
  }, [layout]);
  const pubEdges = useMemo(
    () => buildPublicationObservedEdges(publicationNodes, layout),
    [publicationNodes, layout]
  );
  const distToZoom = (d: number) => Math.max(1.8, Math.min(14, 520 / Math.max(24, d)));

  const [cam, setCam] = useState(() => ({
    x: initialFocus.x * 1.18,
    y: initialFocus.z * 1.18 + initialFocus.y * 0.14,
    zoom: distToZoom(initialFocus.dist || 158),
  }));
  const targetCamRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const [hovered, setHovered] = useState<{ x: number; y: number; record: UniverseNodeRecord } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
  }>({ active: false, sx: 0, sy: 0, ox: 0, oy: 0, moved: false });
  const touchPinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const onFocusRef = useRef(onFocusChange);
  onFocusRef.current = onFocusChange;

  // Report approximate 2D focus back to shared container for seamless 3D switch
  useEffect(() => {
    onFocusRef.current({
      x: cam.x / 1.18,
      y: 0,
      z: cam.y / 1.18,
      dist: Math.max(24, Math.min(240, 520 / Math.max(1.2, cam.zoom))),
    });
  }, [cam]);

  // Animated fly-to & reset commands
  useEffect(() => {
    if (!flyToCommand) return;
    const p = flyToCommand.pos;
    targetCamRef.current = {
      x: p.x * 1.18,
      y: p.z * 1.18 + p.y * 0.14,
      zoom: 9.5,
    };
    if (reducedMotion) {
      setCam(targetCamRef.current);
      targetCamRef.current = null;
    }
  }, [flyToCommand, reducedMotion]);

  useEffect(() => {
    if (resetCommand === 0) return;
    const next = { x: 0, y: 0, zoom: 3.4 };
    if (reducedMotion) {
      setCam(next);
      targetCamRef.current = null;
    } else {
      targetCamRef.current = next;
    }
  }, [resetCommand, reducedMotion]);

  // Smooth camera glide loop when animated target is active
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = targetCamRef.current;
      if (t) {
        setCam((c) => {
          const dx = t.x - c.x;
          const dy = t.y - c.y;
          const dz = t.zoom - c.zoom;
          if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15 && Math.abs(dz) < 0.04) {
            targetCamRef.current = null;
            return t;
          }
          return { x: c.x + dx * 0.16, y: c.y + dy * 0.16, zoom: c.zoom + dz * 0.16 };
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Keyboard pan/zoom accessibility
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 28 / cam.zoom;
    if (e.key === 'ArrowLeft') { e.preventDefault(); targetCamRef.current = null; setCam((c) => ({ ...c, x: c.x - step })); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); targetCamRef.current = null; setCam((c) => ({ ...c, x: c.x + step })); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); targetCamRef.current = null; setCam((c) => ({ ...c, y: c.y - step })); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); targetCamRef.current = null; setCam((c) => ({ ...c, y: c.y + step })); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); setCam((c) => ({ ...c, zoom: Math.min(18, c.zoom * 1.2) })); }
    else if (e.key === '-') { e.preventDefault(); setCam((c) => ({ ...c, zoom: Math.max(1.2, c.zoom * 0.82) })); }
    else if (e.key === 'r' || e.key === 'R') { targetCamRef.current = { x: 0, y: 0, zoom: 3.4 }; }
  };

  // Main Canvas Draw Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 600;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep observatory slate background
      ctx.fillStyle = '#060A13';
      ctx.fillRect(0, 0, w, h);

      const toScreen = (id: string, fallback: Vec3) => {
        const p = relaxedPos.get(id) || { x: fallback.x * 1.18, y: fallback.z * 1.18 + fallback.y * 0.14 };
        return {
          sx: w / 2 + (p.x - cam.x) * cam.zoom,
          sy: h / 2 + (p.y - cam.y) * cam.zoom,
        };
      };
      const worldToScreen = (p: Vec3) => ({
        sx: w / 2 + (p.x * 1.18 - cam.x) * cam.zoom,
        sy: h / 2 + (p.z * 1.18 + p.y * 0.14 - cam.y) * cam.zoom,
      });

      const isHidden = (n: UniverseNodeRecord) => {
        if (hiddenDisciplines.has(n.classification.primaryId)) return true;
        if (nlResult && searchHideUnrelated && !nlResult.directMatchIds.has(n.id) && !nlResult.contextualIds.has(n.id)) return true;
        return false;
      };
      const isHighlighted = (n: UniverseNodeRecord) => {
        if (filterKind && n.kind !== filterKind) return false;
        if (filterDiscipline && n.classification.primaryId !== filterDiscipline && !n.classification.mix.some((m) => m.id === filterDiscipline && m.weight >= 0.16)) {
          return false;
        }
        if (nlResult && !nlResult.directMatchIds.has(n.id)) return false;
        return true;
      };

      // Subtle concentric discipline cluster halos
      for (const c of layout.clusters) {
        if (hiddenDisciplines.has(c.id)) continue;
        const { sx, sy } = worldToScreen(c.center);
        const r = c.radius * 1.18 * cam.zoom;
        const hi = filterDiscipline === c.id;
        ctx.strokeStyle = hi ? `${c.color}66` : `${c.color}1E`;
        ctx.lineWidth = hi ? 1.8 : 1;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      const isClustered2D = layout.displayStats.clusteredMode && !nlResult;
      const bubbleFade = isClustered2D ? Math.max(0, Math.min(1, (4.3 - cam.zoom) / 1.45)) : 0;

      // 1. Observed relationship edges (ALL stratified layers — zero sequential slicing!)
      // Colored by connected project's scientific discipline with clean endpoint filtering.
      if (layers.observedLinks) {
        const isEdgeEndpointHidden = (id: string) => {
          const n = nodeById.get(id);
          return n ? isHidden(n) : false;
        };
        const edgeMatchesFilter = (disciplineId: DisciplineId, ids: [string, string]) => {
          if (hiddenDisciplines.has(disciplineId)) return false;
          if (isEdgeEndpointHidden(ids[0]) || isEdgeEndpointHidden(ids[1])) return false;
          return true;
        };
        const edgeIsHighlighted = (disciplineId: DisciplineId, ids: [string, string]) => {
          const discOk = !filterDiscipline || disciplineId === filterDiscipline;
          const kindOk =
            !filterKind ||
            nodeById.get(ids[0])?.kind === filterKind ||
            nodeById.get(ids[1])?.kind === filterKind;
          const nlOk = !nlResult || nlResult.directMatchIds.has(ids[0]) || nlResult.directMatchIds.has(ids[1]);
          return discOk && kindOk && nlOk;
        };
        const drawObservedSet = (
          edges: Array<{ from: Vec3; to: Vec3; color: string; disciplineId: DisciplineId; endpointIds: [string, string]; priority?: boolean }>,
          baseAlpha: number,
          dimAlpha: number,
          hiAlpha: number,
          widthMult: number
        ) => {
          if (edges.length === 0) return;
          const hasActiveFilter = !!filterDiscipline || !!filterKind || !!nlResult;
          ctx.save();
          ctx.setLineDash([]);
          ctx.lineWidth = Math.max(0.55, Math.min(1.4, cam.zoom * widthMult));
          for (const e of edges) {
            if (!edgeMatchesFilter(e.disciplineId, e.endpointIds)) continue;
            const a = toScreen(e.endpointIds[0], e.from);
            const b = toScreen(e.endpointIds[1], e.to);
            if ((a.sx < -48 && b.sx < -48) || (a.sx > w + 48 && b.sx > w + 48) || (a.sy < -48 && b.sy < -48) || (a.sy > h + 48 && b.sy > h + 48)) {
              continue;
            }
            const hi = e.priority || edgeIsHighlighted(e.disciplineId, e.endpointIds);
            ctx.globalAlpha = (hasActiveFilter ? (hi ? hiAlpha : dimAlpha) : baseAlpha) * (e.disciplineId === 'unclassified' && e.color === '#29384B' ? .38 : 1);
            ctx.strokeStyle = hasActiveFilter && !hi ? '#475569' : e.color;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
          ctx.restore();
        };

        const baseEdgeAlpha = bubbleFade > 0.4 ? 0.16 : 0.28;
        if (layers.funders && layers.projects) {
          drawObservedSet(layout.edges.funding, baseEdgeAlpha, 0.04, 0.52, 0.22);
        }
        if (layers.scientists) {
          drawObservedSet(layout.edges.scientist, 0.26, 0.04, 0.5, 0.2);
        }
        if (layers.institutions) {
          drawObservedSet(layout.edges.institution, 0.22, 0.03, 0.46, 0.18);
        }
        if (layers.opportunities && layers.funders) {
          drawObservedSet(layout.edges.opportunity, 0.34, 0.05, 0.62, 0.22);
        }
        if (layers.publications && pubEdges.length > 0) {
          drawObservedSet(pubEdges, 0.38, 0.06, 0.65, 0.24);
        }
      }

      // 1.5 Multidisciplinary bridge lines (solid = source-reported, dashed = provisional AI-inferred)
      if (multidisciplinaryMode && layout.multiBridgeLines.length > 0) {
        const solidBridges = layout.multiBridgeLines.filter(
          (b) => b.provenance === 'source-reported' && !hiddenDisciplines.has(b.primaryDisciplineId) && !hiddenDisciplines.has(b.secondaryDisciplineId)
        );
        const provBridges = layout.multiBridgeLines.filter(
          (b) => b.provenance === 'provisional' && !hiddenDisciplines.has(b.primaryDisciplineId) && !hiddenDisciplines.has(b.secondaryDisciplineId)
        );
        if (solidBridges.length > 0) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.lineWidth = Math.max(0.7, Math.min(1.4, cam.zoom * 0.22));
          ctx.globalAlpha = 0.26;
          for (const b of solidBridges) {
            const p1 = worldToScreen(b.from);
            const p2 = worldToScreen(b.to);
            ctx.strokeStyle = b.color;
            ctx.beginPath();
            ctx.moveTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
            ctx.stroke();
          }
          ctx.restore();
        }
        if (provBridges.length > 0) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = Math.max(0.6, Math.min(1.2, cam.zoom * 0.18));
          ctx.globalAlpha = 0.2;
          for (const b of provBridges) {
            const p1 = worldToScreen(b.from);
            const p2 = worldToScreen(b.to);
            ctx.strokeStyle = b.color;
            ctx.beginPath();
            ctx.moveTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 2. Potential matchmaking dashed edges
      if (layers.matchmakingLinks && matchmakingEdges.length > 0) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.6;
        for (const e of matchmakingEdges) {
          const a = worldToScreen(e.from);
          const b = worldToScreen(e.to);
          ctx.strokeStyle = e.colorHex;
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2.5 Adaptive Cluster & Subcluster Bubbles (high coverage overview)
      if (layers.projects && bubbleFade > 0.04) {
        ctx.save();
        for (const c of layout.clusters) {
          if (c.projectCount === 0 || hiddenDisciplines.has(c.id)) continue;
          if (filterDiscipline && filterDiscipline !== c.id) continue;
          const { sx, sy } = worldToScreen(c.center);
          const br = Math.max(14, Math.min(58, (7 + Math.log10(1 + c.projectCount) * 6.5) * (cam.zoom / 3.1)));
          ctx.globalAlpha = bubbleFade * 0.2;
          ctx.fillStyle = c.color;
          ctx.beginPath();
          ctx.arc(sx, sy, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = bubbleFade * 0.55;
          ctx.strokeStyle = c.color;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        for (const sub of layout.subclusters) {
          if (hiddenDisciplines.has(sub.clusterId)) continue;
          if (filterDiscipline && filterDiscipline !== sub.clusterId) continue;
          const { sx, sy } = worldToScreen(sub.pos);
          const sr = Math.max(5, Math.min(18, (2.5 + Math.log10(1 + sub.projectCount) * 2.1) * (cam.zoom / 3.1)));
          ctx.globalAlpha = bubbleFade * 0.28;
          ctx.fillStyle = sub.color;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 3. Projects — Circles (smoothly fade in as user zooms past cluster overview)
      if (layers.projects) {
        ctx.save();
        if (isClustered2D && bubbleFade > 0.05) {
          ctx.globalAlpha = Math.max(0.28, 1 - bubbleFade * 0.66);
        }
        for (const p of layout.projects) {
          if (isHidden(p)) continue;
          const { sx, sy } = toScreen(p.id, p.pos);
          if (sx < -12 || sx > w + 12 || sy < -12 || sy > h + 12) continue;
          const r = Math.max(1.7, Math.min(9, p.size * cam.zoom * 0.72));
          const on = isHighlighted(p);
          ctx.globalAlpha = Math.max(.28, 1-bubbleFade*.66) * (p.presentationOpacity ?? 1);
          ctx.fillStyle = on ? p.classification.subShade : '#162131';
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          if (multidisciplinaryMode && on && p.classification.isMultidisciplinary && r >= 2.6) {
            let ang = -Math.PI / 2;
            const ringR = r * 1.48;
            ctx.lineWidth = 1.1;
            for (const share of p.classification.mix) {
              const span = share.weight * Math.PI * 2;
              ctx.strokeStyle = share.color;
              ctx.beginPath();
              ctx.arc(sx, sy, ringR, ang + 0.05, ang + span - 0.05);
              ctx.stroke();
              ang += span;
            }
          }
        }
        ctx.restore();
      }

      // 4. Scientists — Minimalist Human Silhouette (head + torso)
      if (layers.scientists) {
        for (const s of layout.scientists) {
          if (isHidden(s)) continue;
          const { sx, sy } = toScreen(s.id, s.pos);
          if (sx < -14 || sx > w + 14 || sy < -14 || sy > h + 14) continue;
          const r = Math.max(2.1, Math.min(11, s.size * cam.zoom * 0.95));
          const on = isHighlighted(s);
          if (multidisciplinaryMode && on && s.classification.isMultidisciplinary && r >= 3) {
            let ang = -Math.PI / 2;
            const ringR = r * 1.55;
            ctx.lineWidth = 1.25;
            for (const share of s.classification.mix) {
              const span = share.weight * Math.PI * 2;
              ctx.strokeStyle = share.color;
              ctx.beginPath();
              ctx.arc(sx, sy, ringR, ang + 0.05, ang + span - 0.05);
              ctx.stroke();
              ang += span;
            }
          }
          ctx.fillStyle = on ? s.classification.subShade : '#162131';
          ctx.beginPath();
          ctx.arc(sx, sy - r * 0.65, r * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.roundRect(sx - r * 0.62, sy - r * 0.14, r * 1.24, r * 1.05, r * 0.28);
          ctx.fill();
        }
      }

      // 5. Research Organizations — Squares
      if (layers.institutions) {
        for (const o of layout.institutions) {
          if (isHidden(o)) continue;
          const { sx, sy } = toScreen(o.id, o.pos);
          if (sx < -16 || sx > w + 16 || sy < -16 || sy > h + 16) continue;
          const sz = Math.max(3.6, Math.min(16, o.size * cam.zoom * 1.2));
          const on = isHighlighted(o);
          if (multidisciplinaryMode && on && o.classification.isMultidisciplinary && sz >= 5) {
            let ang = -Math.PI / 2;
            const ringR = sz * 0.85;
            ctx.lineWidth = 1.25;
            for (const share of o.classification.mix) {
              const span = share.weight * Math.PI * 2;
              ctx.strokeStyle = share.color;
              ctx.beginPath();
              ctx.arc(sx, sy, ringR, ang + 0.05, ang + span - 0.05);
              ctx.stroke();
              ang += span;
            }
          }
          ctx.fillStyle = on ? o.classification.subShade : '#162131';
          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 0.7;
          ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
          if (cam.zoom > 4.2) ctx.strokeRect(sx - sz / 2, sy - sz / 2, sz, sz);
        }
      }

      // 6. Open Funding Opportunities — Outlined Rings
      if (layers.opportunities) {
        for (const op of layout.opportunities) {
          if (isHidden(op)) continue;
          const { sx, sy } = toScreen(op.id, op.pos);
          if (sx < -16 || sx > w + 16 || sy < -16 || sy > h + 16) continue;
          const r = Math.max(2.9, Math.min(13, op.size * cam.zoom * 1.05));
          ctx.strokeStyle = isHighlighted(op) ? op.classification.subShade : '#162131';
          ctx.lineWidth = Math.max(1.5, r * 0.34);
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 7. Funding Agencies — Radiant Multipointed Stars + Multidisciplinary Arc Segments
      if (layers.funders) {
        for (const f of layout.funders) {
          if (isHidden(f)) continue;
          const { sx, sy } = toScreen(f.id, f.pos);
          if (sx < -32 || sx > w + 32 || sy < -32 || sy > h + 32) continue;
          const r = Math.max(4.6, Math.min(18, f.size * cam.zoom * 1.15));
          const on = isHighlighted(f);
          ctx.save();
          ctx.globalAlpha = f.presentationOpacity ?? 1;

          // Subtle celestial halo so funding hubs shine gently without heavy canvas gradients
          if (on) {
            ctx.save();
            ctx.globalAlpha = 0.12 * (f.presentationOpacity ?? 1);
            ctx.fillStyle = f.classification.subShade;
            ctx.beginPath();
            ctx.arc(sx, sy, r * 1.72, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          if (on && f.classification.isMultidisciplinary) {
            let ang = -Math.PI / 2;
            const ringR = r * 1.5;
            ctx.lineWidth = Math.max(1.6, r * 0.15);
            for (const share of f.classification.mix) {
              const span = share.weight * Math.PI * 2;
              ctx.strokeStyle = share.color;
              ctx.beginPath();
              ctx.arc(sx, sy, ringR, ang + 0.04, ang + span - 0.04);
              ctx.stroke();
              ang += span;
            }
          }

          // 8-pointed alternating starburst icon
          const points = 8;
          const outerLong = r * 1.32;
          const outerShort = r * 0.96;
          const innerR = r * 0.44;
          ctx.fillStyle = on ? f.classification.subShade : '#162131';
          ctx.strokeStyle = on ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          for (let p = 0; p < points * 2; p++) {
            const angle = -Math.PI / 2 + (p * Math.PI) / points;
            const rad = p % 2 === 0 ? ((p / 2) % 2 === 0 ? outerLong : outerShort) : innerR;
            const px = sx + Math.cos(angle) * rad;
            const py = sy + Math.sin(angle) * rad;
            if (p === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Progressive hub labels
          if (on && cam.zoom >= 5.2 && r >= 7.5) {
            ctx.font = '10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = f.classification.primaryColor;
            ctx.fillText(f.label.length > 22 ? `${f.label.slice(0, 21)}…` : f.label, sx, sy - r * 1.68 - 3);
          }
          ctx.restore();
        }
      }

      // 8. Publications & Questions
      if (layers.publications) {
        for (const pub of publicationNodes) {
          const { sx, sy } = worldToScreen(pub.pos);
          ctx.fillStyle = '#E2E8F0';
          ctx.beginPath();
          ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (layers.questions) {
        for (const q of questionNodes) {
          const { sx, sy } = worldToScreen(q.pos);
          ctx.strokeStyle = '#67E8F9';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sy, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Selected entity highlight ring (persists from 3D -> 2D!)
      if (selectedEntityId) {
        const all = [...layout.funders, ...layout.opportunities, ...layout.institutions, ...layout.scientists, ...layout.projects, ...questionNodes, ...publicationNodes];
        const sel = all.find((x) => x.id === selectedEntityId);
        if (sel) {
          const { sx, sy } = toScreen(sel.id, sel.pos);
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(9, sel.size * cam.zoom * 1.7), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Selective discipline cluster labels (include exact project counts in clustered mode)
      if (cam.zoom < 7.8) {
        ctx.textAlign = 'center';
        for (const c of layout.clusters) {
          if (hiddenDisciplines.has(c.id)) continue;
          if (filterDiscipline && filterDiscipline !== c.id) continue;
          const { sx, sy } = worldToScreen(c.center);
          const labelY = sy - c.radius * 0.45 * cam.zoom;
          ctx.font = '500 12.5px Fraunces, Georgia, serif';
          ctx.fillStyle = 'rgba(6,10,19,0.78)';
          ctx.fillText(c.shortLabel, sx + 1, labelY + 1);
          ctx.fillStyle = c.color;
          ctx.fillText(c.shortLabel, sx, labelY);
          if (c.projectCount > 0 && cam.zoom < 5.6) {
            ctx.font = '10px "IBM Plex Mono", monospace';
            ctx.fillStyle = '#9EB2CE';
            ctx.fillText(`${c.projectCount.toLocaleString('en-US')}`, sx, labelY + 13);
          }
        }
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [cam, layers, layout, relaxedPos, nodeById, pubEdges, questionNodes, publicationNodes, matchmakingEdges, filterDiscipline, hiddenDisciplines, filterKind, nlResult, searchHideUnrelated, selectedEntityId, multidisciplinaryMode]);

  const pickAt = (clientX: number, clientY: number): UniverseNodeRecord | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    let best: { dist: number; rec: UniverseNodeRecord } | null = null;
    const check = (list: UniverseNodeRecord[], minHit = 11) => {
      for (const item of list) {
        if (hiddenDisciplines.has(item.classification.primaryId)) continue;
        const p = relaxedPos.get(item.id) || { x: item.pos.x * 1.18, y: item.pos.z * 1.18 + item.pos.y * 0.14 };
        const sx = w / 2 + (p.x - cam.x) * cam.zoom;
        const sy = h / 2 + (p.y - cam.y) * cam.zoom;
        const d = Math.hypot(mx - sx, my - sy);
        if (d < Math.max(minHit, item.size * cam.zoom * 1.2) && (!best || d < best.dist)) {
          best = { dist: d, rec: item };
        }
      }
    };
    if (layers.funders) check(layout.funders, 14);
    if (layers.opportunities) check(layout.opportunities, 12);
    if (layers.questions) check(questionNodes, 12);
    if (layers.publications) check(publicationNodes, 12);
    if (layers.scientists) check(layout.scientists, 10);
    if (layers.institutions) check(layout.institutions, 11);
    if (layers.projects) check(layout.projects, 8);
    return best ? (best as { dist: number; rec: UniverseNodeRecord }).rec : null;
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label="Interactive 2D scientific network graph. Use arrow keys to pan, plus or minus to zoom, R to reset."
      className="relative w-full h-full bg-[#060A13] overflow-hidden outline-none touch-none"
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          targetCamRef.current = null;
          dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y, moved: false };
        }}
        onMouseMove={(e) => {
          if (dragRef.current.active) {
            const dx = e.clientX - dragRef.current.sx;
            const dy = e.clientY - dragRef.current.sy;
            if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
            setCam((c) => ({ ...c, x: dragRef.current.ox - dx / c.zoom, y: dragRef.current.oy - dy / c.zoom }));
            setHovered(null);
            return;
          }
          const rec = pickAt(e.clientX, e.clientY);
          const rect = e.currentTarget.getBoundingClientRect();
          if (rec) {
            e.currentTarget.style.cursor = 'pointer';
            setHovered({ x: e.clientX - rect.left, y: e.clientY - rect.top, record: rec });
          } else {
            e.currentTarget.style.cursor = 'grab';
            setHovered(null);
          }
        }}
        onMouseUp={() => { dragRef.current.active = false; }}
        onMouseLeave={() => { dragRef.current.active = false; setHovered(null); }}
        onTouchStart={(e) => {
          targetCamRef.current = null;
          if (e.touches.length === 1) {
            const t = e.touches[0];
            dragRef.current = { active: true, sx: t.clientX, sy: t.clientY, ox: cam.x, oy: cam.y, moved: false };
            touchPinchRef.current = null;
          } else if (e.touches.length === 2) {
            const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            touchPinchRef.current = { dist: d, zoom: cam.zoom };
            dragRef.current.active = false;
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 1 && dragRef.current.active) {
            const t = e.touches[0];
            const dx = t.clientX - dragRef.current.sx;
            const dy = t.clientY - dragRef.current.sy;
            if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
            setCam((c) => ({ ...c, x: dragRef.current.ox - dx / c.zoom, y: dragRef.current.oy - dy / c.zoom }));
          } else if (e.touches.length === 2 && touchPinchRef.current) {
            const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            const nextZoom = Math.max(1.2, Math.min(18, touchPinchRef.current.zoom * (d / touchPinchRef.current.dist)));
            setCam((c) => ({ ...c, zoom: nextZoom }));
          }
        }}
        onTouchEnd={(e) => {
          if (dragRef.current.active && !dragRef.current.moved && e.changedTouches.length === 1) {
            const t = e.changedTouches[0];
            const rec = pickAt(t.clientX, t.clientY);
            if (rec) onSelectEntity(rec.entity);
          }
          dragRef.current.active = false;
          touchPinchRef.current = null;
        }}
        onWheel={(e) => {
          e.preventDefault();
          targetCamRef.current = null;
          setCam((c) => ({ ...c, zoom: Math.max(1.2, Math.min(18, c.zoom * (e.deltaY > 0 ? 0.9 : 1.1))) }));
        }}
        onClick={(e) => {
          if (dragRef.current.moved) return;
          const rec = pickAt(e.clientX, e.clientY);
          if (rec) onSelectEntity(rec.entity);
        }}
      />

      {/* Hover Tooltip */}
      {hovered && (
        <div
          className="pointer-events-none absolute z-20 max-w-[270px] rounded-md bg-[#09111E] border border-[#2B3B54] px-3 py-2 text-[11.5px] shadow-xl"
          style={{
            left: Math.min(hovered.x + 14, (containerRef.current?.clientWidth || 900) - 285),
            top: Math.max(14, hovered.y - 10),
          }}
        >
          <div className="flex items-center gap-2">
            <EntityShapeGlyph kind={hovered.record.kind} color={hovered.record.classification.primaryColor} size={14} />
            <div className="font-semibold text-[#F1F5F9] leading-snug">{hovered.record.label}</div>
          </div>
          <div className="font-mono text-[10px] text-[#8EA2BF] mt-1">{hovered.record.subtitle}</div>
        </div>
      )}
    </div>
  );
};

