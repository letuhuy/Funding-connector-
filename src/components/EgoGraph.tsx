import React, { useMemo, useRef, useState, useEffect } from 'react';
import * as d3 from 'd3';
import { ArrowLeft, Maximize2 } from 'lucide-react';
import type { AsehDataset, SelectedEntity } from '../types/commons';
import { formatMoney } from '../data/matchingEngine';

interface EgoGraphProps {
  dataset: AsehDataset;
  root: SelectedEntity;
  isDark: boolean;
  onSelectEntity: (entity: SelectedEntity) => void;
  onBack?: () => void;
}

interface EgoNode {
  id: string;
  label: string;
  kind: 'root' | 'project' | 'scientist' | 'funder' | 'organization' | 'opportunity';
  x: number;
  y: number;
  entity: SelectedEntity;
}

function clip(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

export const EgoGraph: React.FC<EgoGraphProps> = ({ dataset, root, isDark, onSelectEntity, onBack }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const layout = useMemo(() => {
    const W = 920;
    const H = 520;
    const cx = W / 2;
    const cy = H / 2;
    const nodes: EgoNode[] = [];
    const seen = new Set<string>();

    const rootTitle =
      root.kind === 'project'
        ? root.item.title
        : root.kind === 'opportunity'
          ? root.item.title
          : root.kind === 'scientist'
            ? root.item.name
            : root.kind === 'funder'
              ? root.item.name
              : root.kind === 'organization'
                ? root.item.name
                : root.kind === 'funder_group'
                  ? root.funderName
                  : 'Entity';

    nodes.push({ id: 'root', label: clip(rootTitle, 30), kind: 'root', x: cx, y: cy, entity: root });

    const rawNeighbors: Array<{ id: string; label: string; kind: EgoNode['kind']; entity: SelectedEntity }> = [];

    const add = (id: string, label: string, kind: EgoNode['kind'], entity: SelectedEntity) => {
      if (seen.has(id) || rawNeighbors.length >= 16) return;
      seen.add(id);
      rawNeighbors.push({ id, label: clip(label, 24), kind, entity });
    };

    if (root.kind === 'project') {
      const p = root.item;
      for (const f of p.funders || []) {
        const ent = dataset.funderDirectory.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
        if (ent) add(`f:${ent.id}`, ent.name, 'funder', { kind: 'funder', item: ent });
      }
      for (const s of p.people || []) {
        const ent = s.id ? dataset.scientistById.get(s.id) : undefined;
        if (ent) add(`s:${ent.id}`, ent.name, 'scientist', { kind: 'scientist', item: ent });
      }
      for (const o of p.orgs || []) {
        const ent = o.id ? dataset.organizationById.get(o.id) : undefined;
        if (ent) add(`o:${ent.id}`, ent.name, 'organization', { kind: 'organization', item: ent });
      }
    } else if (root.kind === 'scientist') {
      const s = root.item;
      for (const pid of s.projectIds.slice(0, 8)) {
        const p = dataset.projectById.get(pid);
        if (p) add(`p:${p.id}`, p.title, 'project', { kind: 'project', item: p });
      }
      for (const fn of s.funders.slice(0, 4)) {
        const ent = dataset.funderDirectory.find((x) => x.name.toLowerCase() === fn.toLowerCase());
        if (ent) add(`f:${ent.id}`, ent.name, 'funder', { kind: 'funder', item: ent });
      }
      for (const on of s.orgs.slice(0, 4)) {
        const ent = dataset.organizations.find((x) => x.name.toLowerCase() === on.toLowerCase());
        if (ent) add(`o:${ent.id}`, ent.name, 'organization', { kind: 'organization', item: ent });
      }
    } else if (root.kind === 'funder') {
      const f = root.item;
      for (const oid of f.opportunityIds.slice(0, 7)) {
        const o = dataset.opportunityById.get(oid);
        if (o) add(`op:${o.id}`, o.title, 'opportunity', { kind: 'opportunity', item: o });
      }
      for (const pid of f.loadedProjectIds.slice(0, 8)) {
        const p = dataset.projectById.get(pid);
        if (p) add(`p:${p.id}`, p.title, 'project', { kind: 'project', item: p });
      }
    } else if (root.kind === 'organization') {
      const o = root.item;
      for (const pid of o.projectIds.slice(0, 8)) {
        const p = dataset.projectById.get(pid);
        if (p) add(`p:${p.id}`, p.title, 'project', { kind: 'project', item: p });
      }
      for (const sid of o.scientistIds.slice(0, 6)) {
        const s = dataset.scientistById.get(sid);
        if (s) add(`s:${s.id}`, s.name, 'scientist', { kind: 'scientist', item: s });
      }
    } else if (root.kind === 'opportunity') {
      const op = root.item;
      for (const f of op.funders || []) {
        const ent = dataset.funderDirectory.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
        if (ent) {
          add(`f:${ent.id}`, ent.name, 'funder', { kind: 'funder', item: ent });
          for (const oid of ent.opportunityIds.slice(0, 6)) {
            if (oid === op.id) continue;
            const other = dataset.opportunityById.get(oid);
            if (other) add(`op:${other.id}`, other.title, 'opportunity', { kind: 'opportunity', item: other });
          }
          for (const pid of ent.loadedProjectIds.slice(0, 4)) {
            const p = dataset.projectById.get(pid);
            if (p) add(`p:${p.id}`, p.title, 'project', { kind: 'project', item: p });
          }
        }
      }
    }

    const rx = 310;
    const ry = 185;
    rawNeighbors.forEach((n, idx) => {
      const a = (Math.PI * 2 * idx) / Math.max(1, rawNeighbors.length) - Math.PI / 2;
      nodes.push({
        ...n,
        x: cx + Math.cos(a) * rx,
        y: cy + Math.sin(a) * ry,
      });
    });

    return { W, H, nodes, rootSubtitle: root.kind === 'project' ? formatMoney(root.item.amount, root.item.currency) : root.kind };
  }, [dataset, root]);

  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;
    const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([0.5, 2.5]).on('zoom', (e) => {
      d3.select(gRef.current).attr('transform', e.transform.toString());
    });
    zoomRef.current = zoom;
    d3.select(svgRef.current).call(zoom);
    return () => {
      d3.select(svgRef.current).on('.zoom', null);
    };
  }, []);

  const kindColor: Record<EgoNode['kind'], string> = {
    root: isDark ? '#8FB8FF' : '#141C24',
    project: isDark ? '#38BDF8' : '#0369A1',
    scientist: isDark ? '#4ADE80' : '#15803D',
    funder: isDark ? '#FBBF24' : '#B45309',
    organization: isDark ? '#C084FC' : '#6D28D9',
    opportunity: isDark ? '#FB923C' : '#C2410C',
  };

  return (
    <div className="relative rounded-lg border border-[#E2DFD7] dark:border-[#1E293B] network-canvas-bg overflow-hidden">
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/90 dark:bg-[#141C26]/90 border border-[#E2DFD7] dark:border-[#243040] text-xs font-medium text-[#141C24] dark:text-[#E7ECF2] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        )}
        <span className="text-[11px] font-mono text-[#53606E] dark:text-[#94A3B8] bg-white/85 dark:bg-[#141C26]/85 px-2 py-1 rounded border border-[#E2DFD7] dark:border-[#243040]">
          {layout.nodes.length - 1} observed links
        </span>
      </div>
      <button
        type="button"
        onClick={() => svgRef.current && zoomRef.current && d3.select(svgRef.current).transition().duration(200).call(zoomRef.current.transform, d3.zoomIdentity)}
        aria-label="Reset view"
        className="absolute top-3 right-3 z-10 p-1.5 rounded-md bg-white/90 dark:bg-[#141C26]/90 border border-[#E2DFD7] dark:border-[#243040] text-[#334155] dark:text-[#CBD5E1]"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>

      <svg ref={svgRef} viewBox={`0 0 ${layout.W} ${layout.H}`} className="w-full h-[460px] cursor-grab active:cursor-grabbing block">
        <g ref={gRef}>
          {layout.nodes.slice(1).map((n) => {
            const rootNode = layout.nodes[0];
            return (
              <line
                key={`e:${n.id}`}
                x1={rootNode.x}
                y1={rootNode.y}
                x2={n.x}
                y2={n.y}
                stroke={isDark ? '#475569' : '#94A3B8'}
                strokeWidth={hovered === n.id ? 2 : 1.2}
                strokeOpacity={hovered && hovered !== n.id ? 0.25 : 0.7}
              />
            );
          })}
          {layout.nodes.map((n) => (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              className="cursor-pointer"
              onMouseEnter={() => setHovered(n.id)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectEntity(n.entity)}
            >
              <circle
                r={n.kind === 'root' ? 28 : 16}
                fill={n.kind === 'root' ? (isDark ? '#1B2838' : '#141C24') : isDark ? '#141C26' : '#FFFFFF'}
                stroke={kindColor[n.kind]}
                strokeWidth={n.kind === 'root' ? 2.5 : 2}
              />
              <text
                textAnchor="middle"
                dy={3.5}
                className="font-mono text-[8.5px] font-semibold uppercase select-none"
                fill={n.kind === 'root' ? '#FAF9F5' : kindColor[n.kind]}
              >
                {n.kind === 'root' ? 'NODE' : n.kind.slice(0, 3)}
              </text>
              <text
                y={n.kind === 'root' ? 42 : 29}
                textAnchor="middle"
                className="font-sans text-[10.5px] font-medium select-none"
                fill={isDark ? '#E7ECF2' : '#141C24'}
              >
                {n.label}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
};
