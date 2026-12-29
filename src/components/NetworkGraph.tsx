import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Maximize2, Minus, Plus, Eye, EyeOff, Info } from 'lucide-react';
import type {
  AsehDataset,
  AsehOpportunity,
  AsehProject,
  DeadlineInfo,
  FunderEntity,
  FunderProfile,
  MatchBreakdown,
  MatchWeights,
  NetworkLayers,
  OrganizationEntity,
  PublicationEntity,
  SavedState,
  ScientistEntity,
  ScientistProfile,
  ScientificQuestion,
  SelectedEntity,
  UserPerspective,
} from '../types/commons';
import {
  computeDeadlineInfo,
  formatMoney,
  interpolateCompatibilityColor,
  matchFunderToCofunder,
  matchFunderToProject,
  matchFunderToQuestion,
  matchScientistToOpportunity,
  matchScientistToProject,
  matchScientistToScientist,
} from '../data/matchingEngine';

interface NetworkGraphProps {
  dataset: AsehDataset;
  perspective: UserPerspective;
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  weights: MatchWeights;
  layers: NetworkLayers;
  savedState: SavedState;
  localQuestions: ScientificQuestion[];
  livePublications: PublicationEntity[];
  maxConnections: number;
  groupByOrg: boolean;
  showExpired: boolean;
  isDark: boolean;
  searchFilter: string;
  onSelectEntity: (entity: SelectedEntity) => void;
  onToggleExpandOrg?: (orgName: string) => void;
  expandedOrgs: Set<string>;
}

interface OppItemScored {
  opp: AsehOpportunity;
  match: MatchBreakdown;
  deadline: DeadlineInfo;
  maxAmt: number | null;
  orgName: string;
}

interface PositionedNode {
  id: string;
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  badge?: string;
  kind: 'anchor' | 'funder_group' | 'opportunity' | 'scientist' | 'project' | 'institution' | 'question' | 'publication' | 'cofunder';
  radius: number;
  match?: MatchBreakdown;
  deadline?: DeadlineInfo;
  amount?: number | null;
  currency?: string | null;
  isExpanded?: boolean;
  isSaved?: boolean;
  isPrioritized?: boolean;
  isLocal?: boolean;
  oppCount?: number;
  entity: SelectedEntity;
  accentHex?: string;
}

interface PositionedLink {
  id: string;
  source: PositionedNode;
  target: PositionedNode;
  isPrimary: boolean;
  color: string;
  width: number;
  dashed: boolean;
  dotted: boolean;
  opacity: number;
  match?: MatchBreakdown;
  deadline?: DeadlineInfo;
  amountLabel?: string;
  relationType: 'funding' | 'historical' | 'collaboration' | 'affiliation' | 'topic' | 'cofunding';
  notes: string[];
  label: string;
}

function getAgencyMonogram(name: string): { code: string; tint: string } {
  const n = name.toLowerCase();
  if (n.includes('national science foundation') || n === 'nsf') return { code: 'NSF', tint: '#1D4ED8' };
  if (n.includes('national institutes of health') || n === 'nih') return { code: 'NIH', tint: '#0F766E' };
  if (n.includes('health and human services') || n.includes('hhs') || n.includes('cdc') || n.includes('hrsa')) return { code: 'HHS', tint: '#0E7490' };
  if (n.includes('aeronautics and space') || n.includes('nasa')) return { code: 'NASA', tint: '#1E3A8A' };
  if (n.includes('commerce') || n.includes('noaa')) return { code: 'DOC', tint: '#0369A1' };
  if (n.includes('energy') || n.includes('doe')) return { code: 'DOE', tint: '#B45309' };
  if (n.includes('agriculture') || n.includes('usda')) return { code: 'USDA', tint: '#15803D' };
  if (n.includes('environmental protection') || n.includes('epa')) return { code: 'EPA', tint: '#047857' };
  if (n.includes('defense') || n.includes('army') || n.includes('navy') || n.includes('air force') || n.includes('darpa')) return { code: 'DoD', tint: '#334155' };
  if (n.includes('interior') || n.includes('geological') || n.includes('fish and wildlife')) return { code: 'DOI', tint: '#7C2D12' };
  if (n.includes('transportation') || n.includes('faa') || n.includes('dot')) return { code: 'DOT', tint: '#4338CA' };
  if (n.includes('state') || n.includes('embassy') || n.includes('mission to')) return { code: 'DOS', tint: '#475569' };
  if (n.includes('ukri') || n.includes('epsrc') || n.includes('nerc') || n.includes('bbsrc') || n.includes('mrc') || n.includes('esrc') || n.includes('ahrc') || n.includes('stfc')) {
    return { code: name.slice(0, 4).toUpperCase(), tint: '#1E40AF' };
  }
  const initials = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['the', 'and', 'for', 'office'].includes(w.toLowerCase()))
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join('');
  return { code: initials || name.slice(0, 3).toUpperCase(), tint: '#334155' };
}

function truncateLabel(text: string, maxLen: number): string {
  const clean = text.trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/**
 * Compute stroke width from documented funding amount (log scale).
 * Missing/null amounts return a thin neutral baseline so they are NEVER confused with known small awards.
 */
function fundingStrokeWidth(amount: number | null | undefined): { width: number; isMissing: boolean } {
  if (!amount || !Number.isFinite(amount) || amount <= 0) {
    return { width: 1.75, isMissing: true };
  }
  // log10 scale from $10k (4) to $50M (7.7)
  const clamped = Math.max(10_000, Math.min(50_000_000, amount));
  const t = (Math.log10(clamped) - 4) / (7.7 - 4);
  return { width: 1.9 + t * 7.8, isMissing: false };
}

/**
 * Horizontal relaxation strictly preserving Y (deadline coordinate) so time encoding is never corrupted.
 */
function relaxHorizontal(nodes: PositionedNode[], minX: number, maxX: number, minGap = 92, yBucket = 44): void {
  const byBand = new Map<number, PositionedNode[]>();
  for (const n of nodes) {
    const key = Math.round(n.y / yBucket);
    const list = byBand.get(key) || [];
    list.push(n);
    byBand.set(key, list);
  }
  for (const bandNodes of byBand.values()) {
    bandNodes.sort((a, b) => a.x - b.x);
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < bandNodes.length; i++) {
        const prev = bandNodes[i - 1];
        const curr = bandNodes[i];
        const dist = curr.x - prev.x;
        if (dist < minGap) {
          const push = (minGap - dist) / 2;
          prev.x -= push;
          curr.x += push;
        }
      }
      for (const n of bandNodes) {
        n.x = Math.max(minX, Math.min(maxX, n.x));
      }
    }
  }
}

export const NetworkGraph: React.FC<NetworkGraphProps> = ({
  dataset,
  perspective,
  scientistProfile,
  funderProfile,
  weights,
  layers,
  savedState,
  localQuestions,
  livePublications,
  maxConnections,
  groupByOrg,
  showExpired,
  isDark,
  searchFilter,
  onSelectEntity,
  onToggleExpandOrg,
  expandedOrgs,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRootRef = useRef<SVGGElement>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [dimensions, setDimensions] = useState({ width: 1200, height: 680 });
  const [timeScaleMode, setTimeScaleMode] = useState<'compressed' | 'linear'>('compressed');
  const [showLegend, setShowLegend] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('asc-network-legend-open-v1');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {}
    return typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
  });

  useEffect(() => {
    try { localStorage.setItem('asc-network-legend-open-v1', String(showLegend)); } catch {}
  }, [showLegend]);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    title: string;
    subtitle: string;
    match?: MatchBreakdown;
    deadline?: DeadlineInfo;
    amountLabel?: string;
    note?: string;
  } | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(360, Math.round(entry.contentRect.width));
        const h = Math.max(520, Math.round(entry.contentRect.height));
        setDimensions({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Score all opportunities for Scientist perspective
  const scoredOpps = useMemo<OppItemScored[]>(() => {
    if (perspective !== 'scientist') return [];
    const q = searchFilter.trim().toLowerCase();
    const results: OppItemScored[] = [];
    for (const opp of dataset.opportunities) {
      if (savedState.statuses[opp.id] === 'dismissed') continue;
      if (q && !opp._search.includes(q)) continue;
      const deadline = computeDeadlineInfo(opp.deadline, opp.deadlineKind, opp.status);
      if (deadline.kind === 'expired' && !showExpired) continue;
      const match = matchScientistToOpportunity(scientistProfile, opp, weights);
      const rawMax = opp.max !== null && opp.max !== undefined && opp.max !== '' ? Number(opp.max) : null;
      const maxAmt = rawMax && Number.isFinite(rawMax) && rawMax > 0 ? rawMax : null;
      const orgName = opp.funders?.[0]?.name || opp.provider || 'Unattributed agency';
      results.push({ opp, match, deadline, maxAmt, orgName });
    }
    results.sort((a, b) => {
      const aPrio = savedState.statuses[a.opp.id] === 'prioritized' ? 1 : 0;
      const bPrio = savedState.statuses[b.opp.id] === 'prioritized' ? 1 : 0;
      if (aPrio !== bPrio) return bPrio - aPrio;
      const aScore = a.match.score ?? -1;
      const bScore = b.match.score ?? -1;
      if (aScore !== bScore) return bScore - aScore;
      return (a.deadline.daysRemaining ?? 9999) - (b.deadline.daysRemaining ?? 9999);
    });
    return results;
  }, [dataset.opportunities, perspective, scientistProfile, weights, savedState.statuses, showExpired, searchFilter]);

  // Score projects for Funder perspective
  const scoredProjects = useMemo(() => {
    if (perspective !== 'funder') return [];
    const q = searchFilter.trim().toLowerCase();
    const list: Array<{ project: AsehProject; match: MatchBreakdown; amount: number | null }> = [];
    for (const p of dataset.projects) {
      if (savedState.statuses[p.id] === 'dismissed') continue;
      if (q && !p._search.includes(q)) continue;
      // Bias slightly toward active projects with summaries & people for richer graph exploration
      if (!p.summary && !p.topics?.length) continue;
      const match = matchFunderToProject(funderProfile, p, weights);
      const amt = p.amount ? Number(p.amount) : null;
      list.push({
        project: p,
        match,
        amount: amt && Number.isFinite(amt) && amt > 0 ? amt : null,
      });
    }
    list.sort((a, b) => {
      const aPrio = savedState.statuses[a.project.id] === 'prioritized' ? 1 : 0;
      const bPrio = savedState.statuses[b.project.id] === 'prioritized' ? 1 : 0;
      if (aPrio !== bPrio) return bPrio - aPrio;
      const diff = (b.match.score ?? -1) - (a.match.score ?? -1);
      if (diff !== 0) return diff;
      const aAct = a.project.status === 'active' ? 1 : 0;
      const bAct = b.project.status === 'active' ? 1 : 0;
      return bAct - aAct;
    });
    return list;
  }, [dataset.projects, perspective, funderProfile, weights, savedState.statuses, searchFilter]);

  // Build layout geometry
  const graphData = useMemo(() => {
    const W = Math.max(980, dimensions.width);
    const H = Math.max(600, dimensions.height);
    const centerX = W / 2;

    const nodes: PositionedNode[] = [];
    const links: PositionedLink[] = [];
    const timelineGuides: Array<{ y: number; label: string; sub: string }> = [];

    if (perspective === 'scientist') {
      const anchorY = H - 82;
      const topPad = 62;
      const timelineSpan = anchorY - topPad - 54;

      const leftZoneX = 115;
      const rightZoneX = W - 115;
      const mainMinX = 225;
      const mainMaxX = W - 225;

      // Timeline Y mapping (strictly chronological distance above scientist)
      const mapDaysToY = (days: number): number => {
        if (days < 0) return anchorY - 22; // expired just above anchor if shown
        const clamped = Math.max(0, Math.min(730, days));
        if (timeScaleMode === 'linear') {
          const frac = Math.min(1, clamped / 365);
          return anchorY - 76 - frac * (timelineSpan - 32);
        }
        // Compressed piecewise log-like scale aligning directly to requested guides
        let frac: number;
        if (clamped <= 7) frac = (clamped / 7) * 0.14;
        else if (clamped <= 30) frac = 0.14 + ((clamped - 7) / 23) * 0.17;
        else if (clamped <= 90) frac = 0.31 + ((clamped - 30) / 60) * 0.19;
        else if (clamped <= 180) frac = 0.50 + ((clamped - 90) / 90) * 0.18;
        else if (clamped <= 365) frac = 0.68 + ((clamped - 180) / 185) * 0.17;
        else frac = 0.85 + Math.min(1, (clamped - 365) / 365) * 0.15;
        return anchorY - 72 - frac * timelineSpan;
      };

      const guideDefs =
        timeScaleMode === 'compressed'
          ? [
              { d: 7, label: '7 days', sub: 'Urgent' },
              { d: 30, label: '30 days', sub: 'Near-term' },
              { d: 90, label: '90 days', sub: 'Quarter' },
              { d: 180, label: '6 months', sub: 'Mid-horizon' },
              { d: 365, label: '1 year+', sub: 'Long horizon' },
            ]
          : [
              { d: 30, label: '30 days', sub: 'Linear scale' },
              { d: 90, label: '90 days', sub: '' },
              { d: 180, label: '6 months', sub: '' },
              { d: 270, label: '9 months', sub: '' },
              { d: 365, label: '1 year+', sub: '' },
            ];
      for (const gd of guideDefs) {
        timelineGuides.push({ y: mapDaysToY(gd.d), label: gd.label, sub: gd.sub });
      }

      const anchor: PositionedNode = {
        id: 'anchor:scientist',
        x: centerX,
        y: anchorY,
        label: scientistProfile.name,
        sublabel: scientistProfile.institution || 'Independent researcher',
        kind: 'anchor',
        radius: 30,
        entity: {
          kind: 'edge',
          label: scientistProfile.name,
          relationType: 'collaboration',
          notes: [
            `Disciplines: ${scientistProfile.disciplines.join(', ') || 'None specified'}`,
            `Topics: ${scientistProfile.topics.slice(0, 8).join(', ') || 'None specified'}`,
            `Target award: ${scientistProfile.desiredFundingMin ? formatMoney(scientistProfile.desiredFundingMin, scientistProfile.desiredCurrency) : 'Any'} – ${scientistProfile.desiredFundingMax ? formatMoney(scientistProfile.desiredFundingMax, scientistProfile.desiredCurrency) : 'Any'}`,
          ],
        },
      };
      nodes.push(anchor);

      // Build funding nodes (either grouped by org with expand-on-click, or individual calls)
      const fundingNodes: PositionedNode[] = [];

      if (groupByOrg) {
        const grouped = new Map<string, OppItemScored[]>();
        for (const item of scoredOpps) {
          const arr = grouped.get(item.orgName) || [];
          arr.push(item);
          grouped.set(item.orgName, arr);
        }
        const sortedGroups = [...grouped.entries()]
          .map(([orgName, items]) => {
            items.sort((a, b) => (b.match.score ?? -1) - (a.match.score ?? -1));
            const best = items[0];
            // Pick nearest dated/estimated deadline among top matching calls for positioning
            const datedItems = items.filter((i) => i.deadline.daysRemaining !== null && i.deadline.daysRemaining >= 0);
            const nearest = datedItems.length
              ? datedItems.reduce((acc, cur) => ((cur.deadline.daysRemaining ?? 99999) < (acc.deadline.daysRemaining ?? 99999) ? cur : acc))
              : best;
            const maxKnown = items.reduce<number | null>((acc, cur) => (cur.maxAmt && (!acc || cur.maxAmt > acc) ? cur.maxAmt : acc), null);
            const curr = items.find((i) => i.opp.currency)?.opp.currency || null;
            return { orgName, items, best, nearest, maxKnown, curr };
          })
          .sort((a, b) => (b.best.match.score ?? -1) - (a.best.match.score ?? -1))
          .slice(0, maxConnections);

        const datedGroups: typeof sortedGroups = [];
        const rollingGroups: typeof sortedGroups = [];
        const unknownGroups: typeof sortedGroups = [];
        for (const g of sortedGroups) {
          if (g.nearest.deadline.kind === 'rolling') rollingGroups.push(g);
          else if (g.nearest.deadline.kind === 'missing') unknownGroups.push(g);
          else datedGroups.push(g);
        }

        const spreadX = (idx: number, count: number) => {
          if (count === 1) return centerX;
          const span = mainMaxX - mainMinX;
          return mainMinX + (span * idx) / (count - 1);
        };

        // Dated/estimated orgs
        datedGroups.forEach((g, idx) => {
          const isExp = expandedOrgs.has(g.orgName);
          const { code, tint } = getAgencyMonogram(g.orgName);
          const baseX = spreadX(idx, datedGroups.length);
          const baseY = mapDaysToY(g.nearest.deadline.daysRemaining ?? 180);
          const funderEnt = dataset.funderDirectory.find((f) => f.name.toLowerCase() === g.orgName.toLowerCase());

          if (isExp) {
            // Expand org into individual calls positioned at their own exact deadlines!
            const callsToShow = g.items.slice(0, 6);
            callsToShow.forEach((c, cIdx) => {
              const offset = callsToShow.length === 1 ? 0 : (cIdx - (callsToShow.length - 1) / 2) * 86;
              let cx = Math.max(mainMinX, Math.min(mainMaxX, baseX + offset));
              let cy = baseY;
              if (c.deadline.kind === 'rolling') {
                cx = leftZoneX;
                cy = topPad + 90 + cIdx * 78;
              } else if (c.deadline.kind === 'missing') {
                cx = rightZoneX;
                cy = topPad + 90 + cIdx * 78;
              } else if (c.deadline.daysRemaining !== null) {
                cy = mapDaysToY(c.deadline.daysRemaining);
              }
              fundingNodes.push({
                id: `opp:${c.opp.id}`,
                x: cx,
                y: cy,
                label: truncateLabel(c.opp.title, 26),
                sublabel: `${c.deadline.shortLabel}`,
                badge: code,
                accentHex: tint,
                kind: 'opportunity',
                radius: 17,
                match: c.match,
                deadline: c.deadline,
                amount: c.maxAmt,
                currency: c.opp.currency,
                isSaved: savedState.statuses[c.opp.id] === 'saved',
                isPrioritized: savedState.statuses[c.opp.id] === 'prioritized',
                entity: { kind: 'opportunity', item: c.opp, match: c.match, deadline: c.deadline },
              });
            });
          } else {
            fundingNodes.push({
              id: `org_group:${g.orgName}`,
              x: baseX,
              y: baseY,
              label: truncateLabel(g.orgName, 24),
              sublabel: `${g.nearest.deadline.shortLabel} · ${g.items.length} call${g.items.length === 1 ? '' : 's'}`,
              badge: code,
              accentHex: tint,
              kind: 'funder_group',
              radius: 22,
              match: g.best.match,
              deadline: g.nearest.deadline,
              amount: g.maxKnown,
              currency: g.curr,
              oppCount: g.items.length,
              isExpanded: isExp,
              entity: {
                kind: 'funder_group',
                funderName: g.orgName,
                funder: funderEnt,
                opportunities: g.items.slice(0, 20).map((i) => ({ opp: i.opp, match: i.match, deadline: i.deadline })),
                bestMatch: g.best.match,
                nearestDeadline: g.nearest.deadline,
                maxKnownAward: g.maxKnown,
                awardCurrency: g.curr,
              },
            });
          }
        });

        // Rolling zone (left margin)
        rollingGroups.forEach((g, idx) => {
          const { code, tint } = getAgencyMonogram(g.orgName);
          const funderEnt = dataset.funderDirectory.find((f) => f.name.toLowerCase() === g.orgName.toLowerCase());
          fundingNodes.push({
            id: `org_group:${g.orgName}`,
            x: leftZoneX,
            y: topPad + 72 + idx * 82,
            label: truncateLabel(g.orgName, 18),
            sublabel: `Rolling · ${g.items.length}`,
            badge: code,
            accentHex: tint,
            kind: 'funder_group',
            radius: 19,
            match: g.best.match,
            deadline: g.nearest.deadline,
            amount: g.maxKnown,
            currency: g.curr,
            oppCount: g.items.length,
            entity: {
              kind: 'funder_group',
              funderName: g.orgName,
              funder: funderEnt,
              opportunities: g.items.slice(0, 20).map((i) => ({ opp: i.opp, match: i.match, deadline: i.deadline })),
              bestMatch: g.best.match,
              nearestDeadline: g.nearest.deadline,
              maxKnownAward: g.maxKnown,
              awardCurrency: g.curr,
            },
          });
        });

        // Unknown deadline zone (right margin)
        unknownGroups.forEach((g, idx) => {
          const { code, tint } = getAgencyMonogram(g.orgName);
          const funderEnt = dataset.funderDirectory.find((f) => f.name.toLowerCase() === g.orgName.toLowerCase());
          fundingNodes.push({
            id: `org_group:${g.orgName}`,
            x: rightZoneX,
            y: topPad + 72 + idx * 82,
            label: truncateLabel(g.orgName, 18),
            sublabel: `Unknown · ${g.items.length}`,
            badge: code,
            accentHex: tint,
            kind: 'funder_group',
            radius: 19,
            match: g.best.match,
            deadline: g.nearest.deadline,
            amount: g.maxKnown,
            currency: g.curr,
            oppCount: g.items.length,
            entity: {
              kind: 'funder_group',
              funderName: g.orgName,
              funder: funderEnt,
              opportunities: g.items.slice(0, 20).map((i) => ({ opp: i.opp, match: i.match, deadline: i.deadline })),
              bestMatch: g.best.match,
              nearestDeadline: g.nearest.deadline,
              maxKnownAward: g.maxKnown,
              awardCurrency: g.curr,
            },
          });
        });
      } else {
        // Individual opportunity mode
        const slice = scoredOpps.slice(0, maxConnections);
        const dated = slice.filter((i) => i.deadline.kind === 'dated' || i.deadline.kind === 'estimated' || i.deadline.kind === 'expired');
        const rolling = slice.filter((i) => i.deadline.kind === 'rolling');
        const unknown = slice.filter((i) => i.deadline.kind === 'missing');

        dated.forEach((c, idx) => {
          const { code, tint } = getAgencyMonogram(c.orgName);
          const frac = dated.length === 1 ? 0.5 : idx / (dated.length - 1);
          const x = mainMinX + frac * (mainMaxX - mainMinX);
          const y = mapDaysToY(c.deadline.daysRemaining ?? 180);
          fundingNodes.push({
            id: `opp:${c.opp.id}`,
            x,
            y,
            label: truncateLabel(c.opp.title, 24),
            sublabel: `${code} · ${c.deadline.shortLabel}`,
            badge: code,
            accentHex: tint,
            kind: 'opportunity',
            radius: 18,
            match: c.match,
            deadline: c.deadline,
            amount: c.maxAmt,
            currency: c.opp.currency,
            isSaved: savedState.statuses[c.opp.id] === 'saved',
            isPrioritized: savedState.statuses[c.opp.id] === 'prioritized',
            entity: { kind: 'opportunity', item: c.opp, match: c.match, deadline: c.deadline },
          });
        });

        rolling.forEach((c, idx) => {
          const { code, tint } = getAgencyMonogram(c.orgName);
          fundingNodes.push({
            id: `opp:${c.opp.id}`,
            x: leftZoneX,
            y: topPad + 72 + idx * 78,
            label: truncateLabel(c.opp.title, 18),
            sublabel: 'Rolling',
            badge: code,
            accentHex: tint,
            kind: 'opportunity',
            radius: 16,
            match: c.match,
            deadline: c.deadline,
            amount: c.maxAmt,
            currency: c.opp.currency,
            isSaved: savedState.statuses[c.opp.id] === 'saved',
            entity: { kind: 'opportunity', item: c.opp, match: c.match, deadline: c.deadline },
          });
        });

        unknown.forEach((c, idx) => {
          const { code, tint } = getAgencyMonogram(c.orgName);
          fundingNodes.push({
            id: `opp:${c.opp.id}`,
            x: rightZoneX,
            y: topPad + 72 + idx * 78,
            label: truncateLabel(c.opp.title, 18),
            sublabel: 'Unknown date',
            badge: code,
            accentHex: tint,
            kind: 'opportunity',
            radius: 16,
            match: c.match,
            deadline: c.deadline,
            amount: c.maxAmt,
            currency: c.opp.currency,
            isSaved: savedState.statuses[c.opp.id] === 'saved',
            entity: { kind: 'opportunity', item: c.opp, match: c.match, deadline: c.deadline },
          });
        });
      }

      // Horizontal anti-overlap strictly keeping Y (deadline coordinate) fixed
      const mainDatedNodes = fundingNodes.filter((n) => n.x >= mainMinX - 1 && n.x <= mainMaxX + 1);
      relaxHorizontal(mainDatedNodes, mainMinX, mainMaxX, 96, 48);

      for (const fn of fundingNodes) {
        nodes.push(fn);
        const { width, isMissing } = fundingStrokeWidth(fn.amount);
        const color = interpolateCompatibilityColor(fn.match?.score ?? null, isDark);
        const isEst = fn.deadline?.kind === 'estimated';
        links.push({
          id: `link:${anchor.id}->${fn.id}`,
          source: anchor,
          target: fn,
          isPrimary: true,
          color,
          width,
          dashed: isEst,
          dotted: isMissing && !isEst,
          opacity: hoveredId ? (hoveredId === fn.id || hoveredId === anchor.id ? 0.96 : 0.16) : 0.82,
          match: fn.match,
          deadline: fn.deadline,
          amountLabel: fn.amount ? `Up to ${formatMoney(fn.amount, fn.currency)}` : 'Award amount not reported',
          relationType: 'funding',
          label: `${fn.label} · ${fn.match?.label || 'Insufficient info'}`,
          notes: [
            ...(fn.match?.reasons || []),
            fn.amount ? `Encoded thickness: max award ${formatMoney(fn.amount, fn.currency)}.` : 'Dotted stroke: award amount not reported in source.',
            isEst ? 'Dashed line: forecast / estimated deadline.' : '',
          ].filter(Boolean),
        });
      }

      // OPTIONAL SECONDARY LAYERS (neutral lines, NEVER disrupt funding deadline Y!)
      if (layers.scientists) {
        const matchedSci = dataset.scientists
          .map((s) => ({ s, match: matchScientistToScientist(scientistProfile, s) }))
          .filter((x) => (x.match.score ?? 0) >= 28)
          .sort((a, b) => (b.match.score ?? 0) - (a.match.score ?? 0))
          .slice(0, 7);

        matchedSci.forEach((entry, idx) => {
          const angle = Math.PI * (0.2 + (idx / Math.max(1, matchedSci.length - 1)) * 0.6);
          const rx = Math.min(340, (mainMaxX - mainMinX) * 0.44);
          const ry = 135;
          const sNode: PositionedNode = {
            id: `sci:${entry.s.id}`,
            x: centerX + Math.cos(angle) * rx * (idx % 2 === 0 ? -1 : 1) * 0.78,
            y: anchorY - 125 - Math.sin(angle) * ry * 0.45,
            label: truncateLabel(entry.s.name, 18),
            sublabel: entry.s.orgs[0] ? truncateLabel(entry.s.orgs[0], 18) : 'Public record',
            kind: 'scientist',
            radius: 13,
            match: entry.match,
            entity: { kind: 'scientist', item: entry.s, match: entry.match },
          };
          nodes.push(sNode);
          links.push({
            id: `slink:${anchor.id}->${sNode.id}`,
            source: anchor,
            target: sNode,
            isPrimary: false,
            color: isDark ? '#64748B' : '#94A3B8',
            width: 1.2,
            dashed: true,
            dotted: false,
            opacity: hoveredId ? (hoveredId === sNode.id ? 0.9 : 0.14) : 0.55,
            relationType: 'collaboration',
            label: `Potential peer: ${entry.s.name}`,
            notes: ['Dashed neutral edge: observed public researcher record (not a funding offer).', ...entry.match.reasons],
          });
        });
      }

      if (layers.projects) {
        const matchedProj = dataset.projects
          .map((p) => ({ p, match: matchScientistToProject(scientistProfile, p) }))
          .filter((x) => (x.match.score ?? 0) >= 35)
          .sort((a, b) => (b.match.score ?? 0) - (a.match.score ?? 0))
          .slice(0, 6);

        matchedProj.forEach((entry, idx) => {
          const pNode: PositionedNode = {
            id: `proj:${entry.p.id}`,
            x: mainMinX + 45 + (idx / Math.max(1, matchedProj.length - 1)) * (mainMaxX - mainMinX - 90),
            y: anchorY - 225 - (idx % 2) * 34,
            label: truncateLabel(entry.p.title, 20),
            sublabel: entry.p.status === 'active' ? 'Active award' : `${entry.p.year || 'Past'} award`,
            kind: 'project',
            radius: 12,
            match: entry.match,
            entity: { kind: 'project', item: entry.p, match: entry.match },
          };
          nodes.push(pNode);
          links.push({
            id: `plink:${anchor.id}->${pNode.id}`,
            source: anchor,
            target: pNode,
            isPrimary: false,
            color: isDark ? '#475569' : '#94A3B8',
            width: 1.1,
            dashed: false,
            dotted: true,
            opacity: hoveredId ? (hoveredId === pNode.id ? 0.88 : 0.12) : 0.48,
            relationType: 'historical',
            label: `Related project: ${truncateLabel(entry.p.title, 32)}`,
            notes: ['Dotted neutral edge: existing funded project for context and evidence (not an open call).'],
          });
        });
      }

      if (layers.institutions) {
        const instList = dataset.organizations.slice(0, 5);
        instList.forEach((org, idx) => {
          const oNode: PositionedNode = {
            id: `inst:${org.id}`,
            x: mainMinX + 60 + (idx / Math.max(1, instList.length - 1)) * (mainMaxX - mainMinX - 120),
            y: anchorY - 310 - (idx % 2) * 28,
            label: truncateLabel(org.name, 20),
            sublabel: `${org.projectIds.length} sample grants`,
            kind: 'institution',
            radius: 12,
            entity: { kind: 'organization', item: org },
          };
          nodes.push(oNode);
          const linkTarget = nodes.find((n) => n.kind === 'project');
          if (linkTarget) {
            links.push({
              id: `ilink:${oNode.id}->${linkTarget.id}`,
              source: linkTarget,
              target: oNode,
              isPrimary: false,
              color: isDark ? '#475569' : '#94A3B8',
              width: 1,
              dashed: true,
              dotted: false,
              opacity: 0.35,
              relationType: 'affiliation',
              label: `Institution: ${org.name}`,
              notes: ['Neutral structural edge linking research institutions in the ASEH browse sample.'],
            });
          }
        });
      }

      if (layers.questions) {
        localQuestions.slice(0, 4).forEach((q, idx) => {
          const qNode: PositionedNode = {
            id: `q:${q.id}`,
            x: centerX + (idx - (localQuestions.length - 1) / 2) * 155,
            y: topPad + 14,
            label: truncateLabel(q.title, 22),
            sublabel: 'Local question',
            kind: 'question',
            radius: 14,
            isLocal: true,
            entity: { kind: 'question', item: q },
          };
          nodes.push(qNode);
          links.push({
            id: `qlink:${anchor.id}->${qNode.id}`,
            source: anchor,
            target: qNode,
            isPrimary: false,
            color: isDark ? '#94A3B8' : '#64748B',
            width: 1.1,
            dashed: true,
            dotted: false,
            opacity: hoveredId ? (hoveredId === qNode.id ? 0.9 : 0.12) : 0.42,
            relationType: 'topic',
            label: `Research question: ${q.title}`,
            notes: ['User-proposed local research question stored in this browser.'],
          });
        });
      }

      if (layers.publications && livePublications.length > 0) {
        livePublications.slice(0, 5).forEach((pub, idx) => {
          const pNode: PositionedNode = {
            id: `pub:${pub.id}`,
            x: mainMinX + 70 + (idx / Math.max(1, livePublications.length - 1)) * (mainMaxX - mainMinX - 140),
            y: topPad + 54,
            label: truncateLabel(pub.title, 20),
            sublabel: `OpenAlex · ${pub.year || 'n.d.'}`,
            kind: 'publication',
            radius: 11,
            entity: { kind: 'publication', item: pub },
          };
          nodes.push(pNode);
          links.push({
            id: `publink:${anchor.id}->${pNode.id}`,
            source: anchor,
            target: pNode,
            isPrimary: false,
            color: isDark ? '#64748B' : '#94A3B8',
            width: 1,
            dashed: false,
            dotted: true,
            opacity: 0.38,
            relationType: 'topic',
            label: `Publication (OpenAlex CC0): ${pub.title}`,
            notes: ['Live CC0 scholarly record fetched from OpenAlex API.'],
          });
        });
      }
    } else {
      // ================================
      // FUNDER PERSPECTIVE (TOP-CENTER)
      // ================================
      const anchorY = 82;
      const bottomY = H - 70;
      const minX = 140;
      const maxX = W - 140;

      const anchor: PositionedNode = {
        id: 'anchor:funder',
        x: centerX,
        y: anchorY,
        label: funderProfile.name,
        sublabel: funderProfile.organizationType,
        kind: 'anchor',
        radius: 30,
        entity: {
          kind: 'edge',
          label: funderProfile.name,
          relationType: 'funding',
          notes: [
            `Mission: ${funderProfile.mission}`,
            `Budget range: ${funderProfile.budgetMin ? formatMoney(funderProfile.budgetMin, funderProfile.currency) : 'Any'} – ${funderProfile.budgetMax ? formatMoney(funderProfile.budgetMax, funderProfile.currency) : 'Any'}`,
            `Preference: ${funderProfile.fundingPreference.replace('_', ' ')}`,
          ],
        },
      };
      nodes.push(anchor);

      // Horizontal lane bands clearly distinguishing non-temporal placement
      timelineGuides.push(
        { y: 235, label: 'Strongest mission alignment', sub: 'Non-temporal · observed grant awards' },
        { y: 390, label: 'Secondary alignment & collaborators', sub: 'Verify active funding interest before outreach' },
        { y: 535, label: 'Proposed questions & co-funders', sub: 'Local proposals & portfolio overlap' }
      );

      const topProjects = scoredProjects.slice(0, maxConnections);
      topProjects.forEach((item, idx) => {
        const score = item.match.score ?? 30;
        const rowFrac = idx < Math.ceil(topProjects.length / 2) ? 0 : 1;
        const colItems = rowFrac === 0 ? topProjects.slice(0, Math.ceil(topProjects.length / 2)) : topProjects.slice(Math.ceil(topProjects.length / 2));
        const colIdx = rowFrac === 0 ? idx : idx - Math.ceil(topProjects.length / 2);
        const x =
          colItems.length === 1
            ? centerX
            : minX + (colIdx / (colItems.length - 1)) * (maxX - minX);
        // Stronger match closer to funder, clearly non-temporal!
        const y = rowFrac === 0
          ? 220 + (1 - score / 100) * 90
          : 365 + (1 - score / 100) * 90;

        const pNode: PositionedNode = {
          id: `fproj:${item.project.id}`,
          x,
          y: Math.min(bottomY - 60, y),
          label: truncateLabel(item.project.title, 24),
          sublabel: item.project.discipline ? truncateLabel(item.project.discipline, 20) : item.project.provider || 'Grant award',
          kind: 'project',
          radius: 19,
          match: item.match,
          amount: item.amount,
          currency: item.project.currency,
          isSaved: savedState.statuses[item.project.id] === 'saved',
          isPrioritized: savedState.statuses[item.project.id] === 'prioritized',
          entity: { kind: 'project', item: item.project, match: item.match },
        };
        nodes.push(pNode);

        const { width, isMissing } = fundingStrokeWidth(item.amount);
        const color = interpolateCompatibilityColor(item.match.score, isDark);
        links.push({
          id: `flink:${anchor.id}->${pNode.id}`,
          source: anchor,
          target: pNode,
          isPrimary: true,
          color,
          width,
          dashed: false,
          dotted: isMissing,
          opacity: hoveredId ? (hoveredId === pNode.id || hoveredId === anchor.id ? 0.96 : 0.15) : 0.8,
          match: item.match,
          amountLabel: item.amount ? `Historical award: ${formatMoney(item.amount, item.project.currency)}` : 'Award amount not reported',
          relationType: 'historical',
          label: `${pNode.label} · ${item.match.label}`,
          notes: [
            ...item.match.reasons,
            'Note: Observed historical/active grant — not verified as actively requesting funds.',
          ],
        });
      });

      if (layers.scientists) {
        const sciSeen = new Set<string>();
        const sciList: ScientistEntity[] = [];
        for (const item of topProjects.slice(0, 8)) {
          for (const person of item.project.people || []) {
            const key = person.id || '';
            const full = dataset.scientistById.get(key);
            if (full && !sciSeen.has(full.id)) {
              sciSeen.add(full.id);
              sciList.push(full);
            }
          }
        }
        sciList.slice(0, 6).forEach((s, idx) => {
          const sNode: PositionedNode = {
            id: `fsci:${s.id}`,
            x: minX + 40 + (idx / Math.max(1, sciList.slice(0, 6).length - 1)) * (maxX - minX - 80),
            y: Math.min(bottomY - 12, 470 + (idx % 2) * 32),
            label: truncateLabel(s.name, 18),
            sublabel: s.orgs[0] ? truncateLabel(s.orgs[0], 18) : 'Lead researcher',
            kind: 'scientist',
            radius: 14,
            entity: { kind: 'scientist', item: s },
          };
          nodes.push(sNode);
          const projNode = nodes.find((n) => n.kind === 'project' && s.projectIds.includes((n.entity as any).item?.id));
          if (projNode) {
            links.push({
              id: `fslink:${projNode.id}->${sNode.id}`,
              source: projNode,
              target: sNode,
              isPrimary: false,
              color: isDark ? '#64748B' : '#94A3B8',
              width: 1.2,
              dashed: true,
              dotted: false,
              opacity: 0.55,
              relationType: 'collaboration',
              label: `Lead researcher: ${s.name}`,
              notes: ['Publicly linked researcher identity from ASEH snapshot.'],
            });
          }
        });
      }

      if (layers.questions) {
        localQuestions.forEach((q, idx) => {
          const qMatch = matchFunderToQuestion(funderProfile, q);
          const qNode: PositionedNode = {
            id: `fq:${q.id}`,
            x: centerX + (idx - (localQuestions.length - 1) / 2) * 190,
            y: bottomY - 18,
            label: truncateLabel(q.title, 24),
            sublabel: `Local proposal · ${q.estimatedBudget ? formatMoney(q.estimatedBudget, q.currency) : 'Budget TBD'}`,
            kind: 'question',
            radius: 15,
            match: qMatch,
            isLocal: true,
            entity: { kind: 'question', item: q, match: qMatch },
          };
          nodes.push(qNode);
          links.push({
            id: `fqlink:${anchor.id}->${qNode.id}`,
            source: anchor,
            target: qNode,
            isPrimary: true,
            color: interpolateCompatibilityColor(qMatch.score, isDark),
            width: fundingStrokeWidth(q.estimatedBudget).width,
            dashed: true,
            dotted: !q.estimatedBudget,
            opacity: 0.72,
            match: qMatch,
            amountLabel: q.estimatedBudget ? `Requested (est.): ${formatMoney(q.estimatedBudget, q.currency)}` : 'Budget not specified',
            relationType: 'topic',
            label: `Local question: ${q.title}`,
            notes: ['Dashed line: locally created research question (not an external submission).', ...qMatch.reasons],
          });
        });
      }

      if (layers.cofunders) {
        const candidates = dataset.funderDirectory
          .filter((f) => f.disciplines.length > 0)
          .map((f) => ({ f, match: matchFunderToCofunder(funderProfile, f) }))
          .sort((a, b) => (b.match.score ?? -1) - (a.match.score ?? -1))
          .slice(0, 5);
        candidates.forEach((c, idx) => {
          const side = idx % 2 === 0 ? 115 : W - 115;
          const row = Math.floor(idx / 2);
          const cfNode: PositionedNode = {
            id: `cf:${c.f.id}`,
            x: side,
            y: 170 + row * 105,
            label: truncateLabel(c.f.name, 16),
            sublabel: `Co-funder · ${c.match.score ?? '?'}`,
            kind: 'cofunder',
            radius: 16,
            match: c.match,
            entity: { kind: 'funder', item: c.f, match: c.match },
          };
          nodes.push(cfNode);
          links.push({
            id: `cflink:${anchor.id}->${cfNode.id}`,
            source: anchor,
            target: cfNode,
            isPrimary: false,
            color: isDark ? '#94A3B8' : '#64748B',
            width: 1.4,
            dashed: true,
            dotted: false,
            opacity: 0.55,
            relationType: 'cofunding',
            label: `Potential co-funder: ${c.f.name}`,
            notes: ['Portfolio overlap inferred from public award records.'],
          });
        });
      }
    }

    return { W, H, nodes, links, timelineGuides };
  }, [
    dataset,
    dimensions.height,
    dimensions.width,
    expandedOrgs,
    funderProfile,
    groupByOrg,
    hoveredId,
    isDark,
    layers,
    livePublications,
    localQuestions,
    maxConnections,
    perspective,
    savedState.statuses,
    scoredOpps,
    scoredProjects,
    scientistProfile,
    timeScaleMode,
  ]);

  // Set up D3 zoom behavior once
  useEffect(() => {
    const svg = svgRef.current;
    const g = gRootRef.current;
    if (!svg || !g) return;

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.45, 3.2])
      .on('zoom', (event) => {
        d3.select(g).attr('transform', event.transform.toString());
      });

    zoomBehaviorRef.current = zoom;
    d3.select(svg).call(zoom);
    return () => {
      d3.select(svg).on('.zoom', null);
    };
  }, []);

  const handleZoom = (factor: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current).transition().duration(200).call(zoomBehaviorRef.current.scaleBy, factor);
  };

  const handleResetView = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current).transition().duration(260).call(zoomBehaviorRef.current.transform, d3.zoomIdentity);
  };

  const buildCurvePath = (s: PositionedNode, t: PositionedNode) => {
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    // Gentle monotonic vertical Bézier so line length & vertical position clearly convey time remaining
    const cy1 = s.y + dy * 0.42;
    const cy2 = t.y - dy * 0.34;
    const cx1 = s.x + dx * 0.08;
    const cx2 = t.x - dx * 0.14;
    return `M ${s.x} ${s.y} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${t.x} ${t.y}`;
  };

  const renderNodeGlyph = (n: PositionedNode) => {
    const isHov = hoveredId === n.id;
    const strokeMain = isDark ? '#E7ECF2' : '#141C24';
    const surfaceBg = isDark ? '#141C26' : '#FFFFFF';
    const ringColor = n.match ? interpolateCompatibilityColor(n.match.score, isDark) : isDark ? '#64748B' : '#475569';

    if (n.kind === 'anchor') {
      return (
        <g>
          <circle
            r={n.radius + 11}
            fill={isDark ? 'rgba(94,155,255,0.08)' : 'rgba(20,28,36,0.05)'}
          />
          <circle
            r={n.radius}
            fill={isDark ? '#1B2838' : '#141C24'}
            stroke={isDark ? '#8FB8FF' : '#D9D4C7'}
            strokeWidth={2.5}
          />
          {perspective === 'scientist' ? (
            <g fill={isDark ? '#F1F5F9' : '#FAF9F5'} transform="translate(0, -1)">
              <circle cx="0" cy="-9.5" r="4.8" />
              <path d="M-8 -1.8C-8 -3.8 -6 -4.5 0 -4.5C6 -4.5 8 -3.8 8 -1.8V4.2H5.2V13.2H1.4V5.5H-1.4V13.2H-5.2V4.2H-8V-1.8Z" />
            </g>
          ) : (
            <g fill="none" stroke={isDark ? '#F5C84C' : '#EAB308'} strokeWidth={1.8}>
              <polygon points="0,-13 11,0 0,13 -11,0" fill={isDark ? '#D4AF37' : '#F59E0B'} fillOpacity={0.35} />
              <line x1="-11" y1="0" x2="11" y2="0" strokeOpacity={0.75} />
              <line x1="0" y1="-13" x2="0" y2="13" strokeOpacity={0.75} />
            </g>
          )}
          <text
            y={perspective === 'scientist' ? n.radius + 18 : -n.radius - 20}
            textAnchor="middle"
            className="font-sans text-[12px] font-semibold select-none"
            fill={strokeMain}
          >
            {truncateLabel(n.label, 28)}
          </text>
          {n.sublabel && (
            <text
              y={perspective === 'scientist' ? n.radius + 33 : -n.radius - 6}
              textAnchor="middle"
              className="font-mono text-[10px] select-none"
              fill={isDark ? '#94A3B8' : '#5F6B7A'}
            >
              {truncateLabel(n.sublabel, 34)}
            </text>
          )}
        </g>
      );
    }

    if (n.kind === 'funder_group' || n.kind === 'opportunity') {
      return (
        <g>
          {(n.isPrioritized || isHov) && (
            <circle r={n.radius + 6} fill="none" stroke={ringColor} strokeWidth={1.6} strokeOpacity={0.55} />
          )}
          <circle
            r={n.radius}
            fill={surfaceBg}
            stroke={ringColor}
            strokeWidth={n.isSaved ? 3 : 2.2}
          />
          <text
            textAnchor="middle"
            dy={4}
            className="font-mono text-[9.5px] font-medium select-none"
            fill={isDark ? '#E2E8F0' : '#1E293B'}
          >
            {n.badge || 'ORG'}
          </text>
          {n.kind === 'funder_group' && n.oppCount && n.oppCount > 1 && (
            <g transform={`translate(${n.radius - 2}, ${-n.radius + 2})`}>
              <circle r={8} fill={n.accentHex || '#1E293B'} stroke={surfaceBg} strokeWidth={1.5} />
              <text textAnchor="middle" dy={3} className="font-mono text-[8px] font-semibold select-none" fill="#FFFFFF">
                {n.oppCount > 99 ? '99' : n.oppCount}
              </text>
            </g>
          )}
          <text
            y={-n.radius - 8}
            textAnchor="middle"
            className="font-sans text-[11px] font-medium select-none"
            fill={isDark ? '#E7ECF2' : '#141C24'}
          >
            {n.label}
          </text>
          {n.sublabel && (
            <text
              y={n.radius + 14}
              textAnchor="middle"
              className="font-mono text-[9.5px] select-none"
              fill={isDark ? '#9FB0C3' : '#53606E'}
            >
              {n.sublabel}
            </text>
          )}
        </g>
      );
    }

    if (n.kind === 'project') {
      const s = n.radius;
      return (
        <g>
          <rect
            x={-s}
            y={-s}
            width={s * 2}
            height={s * 2}
            rx={6}
            fill={surfaceBg}
            stroke={n.match ? ringColor : isDark ? '#64748B' : '#94A3B8'}
            strokeWidth={n.isSaved ? 2.8 : 1.8}
          />
          <text
            textAnchor="middle"
            dy={3.5}
            className="font-mono text-[9px] font-medium select-none"
            fill={isDark ? '#CBD5E1' : '#334155'}
          >
            PRJ
          </text>
          <text
            y={s + 13}
            textAnchor="middle"
            className="font-sans text-[10.5px] font-medium select-none"
            fill={isDark ? '#E2E8F0' : '#1E293B'}
          >
            {n.label}
          </text>
          {n.sublabel && (
            <text
              y={s + 25}
              textAnchor="middle"
              className="font-mono text-[9px] select-none"
              fill={isDark ? '#94A3B8' : '#64748B'}
            >
              {n.sublabel}
            </text>
          )}
        </g>
      );
    }

    if (n.kind === 'institution') {
      const s = n.radius + 2;
      return (
        <g>
          <polygon
            points={`0,${-s} ${s},0 0,${s} ${-s},0`}
            fill={surfaceBg}
            stroke={isDark ? '#94A3B8' : '#64748B'}
            strokeWidth={1.6}
          />
          <text
            y={s + 12}
            textAnchor="middle"
            className="font-sans text-[9.5px] select-none"
            fill={isDark ? '#CBD5E1' : '#475569'}
          >
            {n.label}
          </text>
        </g>
      );
    }

    if (n.kind === 'question') {
      const r = n.radius;
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        return `${Math.cos(a) * r},${Math.sin(a) * r}`;
      }).join(' ');
      return (
        <g>
          <polygon
            points={pts}
            fill={surfaceBg}
            stroke={n.match ? ringColor : isDark ? '#F59E0B' : '#B45309'}
            strokeWidth={1.8}
            strokeDasharray="3 2"
          />
          <text
            textAnchor="middle"
            dy={4}
            className="font-serif text-[12px] font-semibold select-none"
            fill={isDark ? '#FCD34D' : '#92400E'}
          >
            ?
          </text>
          <text
            y={r + 13}
            textAnchor="middle"
            className="font-sans text-[10px] font-medium select-none"
            fill={isDark ? '#E2E8F0' : '#1E293B'}
          >
            {n.label}
          </text>
          {n.sublabel && (
            <text
              y={r + 24}
              textAnchor="middle"
              className="font-mono text-[8.5px] select-none"
              fill={isDark ? '#94A3B8' : '#64748B'}
            >
              {n.sublabel}
            </text>
          )}
        </g>
      );
    }

    if (n.kind === 'publication') {
      const s = n.radius;
      return (
        <g>
          <rect
            x={-s}
            y={-s * 1.15}
            width={s * 2}
            height={s * 2.3}
            rx={2}
            fill={surfaceBg}
            stroke={isDark ? '#64748B' : '#64748B'}
            strokeWidth={1.3}
          />
          <text
            y={s + 13}
            textAnchor="middle"
            className="font-sans text-[9.5px] select-none"
            fill={isDark ? '#CBD5E1' : '#334155'}
          >
            {n.label}
          </text>
        </g>
      );
    }

    if (n.kind === 'cofunder') {
      return (
        <g>
          <circle
            r={n.radius}
            fill={surfaceBg}
            stroke={isDark ? '#8FB8FF' : '#1E3A8A'}
            strokeWidth={1.8}
            strokeDasharray="4 2"
          />
          <text
            textAnchor="middle"
            dy={3.5}
            className="font-mono text-[8.5px] font-semibold select-none"
            fill={isDark ? '#BFDBFE' : '#1E3A8A'}
          >
            CF
          </text>
          <text
            y={n.radius + 13}
            textAnchor="middle"
            className="font-sans text-[9.5px] font-medium select-none"
            fill={isDark ? '#E2E8F0' : '#1E293B'}
          >
            {n.label}
          </text>
        </g>
      );
    }

    // Scientist node
    return (
      <g>
        <circle
          r={n.radius}
          fill={surfaceBg}
          stroke={isDark ? '#94A3B8' : '#475569'}
          strokeWidth={1.6}
          strokeDasharray="3 2"
        />
        <text
          textAnchor="middle"
          dy={3.5}
          className="font-mono text-[8.5px] font-medium select-none"
          fill={isDark ? '#CBD5E1' : '#334155'}
        >
          {n.label
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join('')
            .toUpperCase()}
        </text>
        <text
          y={n.radius + 12}
          textAnchor="middle"
          className="font-sans text-[9.5px] font-medium select-none"
          fill={isDark ? '#E2E8F0' : '#1E293B'}
        >
          {n.label}
        </text>
      </g>
    );
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-[540px] network-canvas-bg overflow-hidden rounded-lg border border-[#E2DFD7] dark:border-[#1E293B]"
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${graphData.W} ${graphData.H}`}
        className="w-full h-full cursor-grab active:cursor-grabbing block"
        role="img"
        aria-label={
          perspective === 'scientist'
            ? 'Personalized scientific funding network positioned by application deadline'
            : 'Personalized funder matchmaking network showing mission-aligned research projects and scientists'
        }
      >
        <g ref={gRootRef}>
          {/* Special labeled lateral bands for Scientist timeline view */}
          {perspective === 'scientist' && (
            <g className="pointer-events-none select-none">
              {/* Rolling region */}
              <rect
                x={20}
                y={22}
                width={175}
                height={graphData.H - 44}
                rx={10}
                fill={isDark ? 'rgba(30, 41, 59, 0.34)' : 'rgba(226, 223, 215, 0.36)'}
                stroke={isDark ? 'rgba(148,163,184,0.18)' : 'rgba(20,28,36,0.12)'}
                strokeDasharray="4 4"
              />
              <text
                x={107}
                y={46}
                textAnchor="middle"
                className="font-mono text-[10px] font-medium uppercase tracking-wider"
                fill={isDark ? '#94A3B8' : '#53606E'}
              >
                Rolling deadlines
              </text>
              <text
                x={107}
                y={60}
                textAnchor="middle"
                className="font-sans text-[9.5px]"
                fill={isDark ? '#64748B' : '#73808E'}
              >
                Non-fixed cycle
              </text>

              {/* Unknown region */}
              <rect
                x={graphData.W - 195}
                y={22}
                width={175}
                height={graphData.H - 44}
                rx={10}
                fill={isDark ? 'rgba(30, 41, 59, 0.34)' : 'rgba(226, 223, 215, 0.36)'}
                stroke={isDark ? 'rgba(148,163,184,0.18)' : 'rgba(20,28,36,0.12)'}
                strokeDasharray="4 4"
              />
              <text
                x={graphData.W - 107}
                y={46}
                textAnchor="middle"
                className="font-mono text-[10px] font-medium uppercase tracking-wider"
                fill={isDark ? '#94A3B8' : '#53606E'}
              >
                Unknown deadlines
              </text>
              <text
                x={graphData.W - 107}
                y={60}
                textAnchor="middle"
                className="font-sans text-[9.5px]"
                fill={isDark ? '#64748B' : '#73808E'}
              >
                Verify with funder
              </text>
            </g>
          )}

          {/* Horizontal timeline / alignment guides */}
          <g className="pointer-events-none select-none">
            {graphData.timelineGuides.map((g, idx) => (
              <g key={idx}>
                <line
                  x1={perspective === 'scientist' ? 205 : 44}
                  x2={perspective === 'scientist' ? graphData.W - 205 : graphData.W - 44}
                  y1={g.y}
                  y2={g.y}
                  stroke={isDark ? 'rgba(148,163,184,0.18)' : 'rgba(20,28,36,0.10)'}
                  strokeWidth={1}
                  strokeDasharray={perspective === 'scientist' ? '3 5' : '2 6'}
                />
                <text
                  x={perspective === 'scientist' ? 212 : 48}
                  y={g.y - 6}
                  className="font-mono text-[10px] font-medium"
                  fill={isDark ? '#8B9BB0' : '#5F6B7A'}
                >
                  {g.label}
                  {g.sub ? ` · ${g.sub}` : ''}
                </text>
              </g>
            ))}
          </g>

          {/* Secondary non-funding edges */}
          <g>
            {graphData.links
              .filter((l) => !l.isPrimary)
              .map((l) => (
                <path
                  key={l.id}
                  d={buildCurvePath(l.source, l.target)}
                  fill="none"
                  stroke={l.color}
                  strokeWidth={l.width}
                  strokeDasharray={l.dashed ? '4 4' : l.dotted ? '1.5 3.5' : undefined}
                  opacity={l.opacity}
                  className="transition-opacity duration-150"
                />
              ))}
          </g>

          {/* Primary compatibility / funding edges */}
          <g>
            {graphData.links
              .filter((l) => l.isPrimary)
              .map((l) => (
                <g key={l.id}>
                  {/* Invisible wider hit area for smooth clicking/hovering */}
                  <path
                    d={buildCurvePath(l.source, l.target)}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={Math.max(12, l.width + 6)}
                    className="cursor-pointer"
                    onMouseEnter={(e) => {
                      setHoveredId(l.target.id);
                      const rect = containerRef.current?.getBoundingClientRect();
                      setHoverInfo({
                        x: e.clientX - (rect?.left || 0),
                        y: e.clientY - (rect?.top || 0),
                        title: l.label,
                        subtitle: l.dashed ? 'Forecast / estimated connection' : l.dotted ? 'Amount not reported' : 'Confirmed dated connection',
                        match: l.match,
                        deadline: l.deadline,
                        amountLabel: l.amountLabel,
                      });
                    }}
                    onMouseMove={(e) => {
                      const rect = containerRef.current?.getBoundingClientRect();
                      setHoverInfo((prev) =>
                        prev ? { ...prev, x: e.clientX - (rect?.left || 0), y: e.clientY - (rect?.top || 0) } : null
                      );
                    }}
                    onMouseLeave={() => {
                      setHoveredId(null);
                      setHoverInfo(null);
                    }}
                    onClick={() =>
                      onSelectEntity({
                        kind: 'edge',
                        label: l.label,
                        relationType: l.relationType,
                        match: l.match,
                        deadline: l.deadline,
                        amountLabel: l.amountLabel,
                        notes: l.notes,
                        sourceEntity: l.target.entity,
                      })
                    }
                  />
                  <path
                    d={buildCurvePath(l.source, l.target)}
                    fill="none"
                    stroke={l.color}
                    strokeWidth={hoveredId === l.target.id ? l.width + 1.4 : l.width}
                    strokeLinecap="round"
                    strokeDasharray={l.dashed ? '7 5' : l.dotted ? '2 4' : undefined}
                    opacity={l.opacity}
                    className="pointer-events-none transition-[opacity,stroke-width] duration-150"
                  />
                </g>
              ))}
          </g>

          {/* Nodes */}
          <g>
            {graphData.nodes.map((n) => (
              <g
                key={n.id}
                transform={`translate(${n.x}, ${n.y})`}
                className="cursor-pointer"
                onMouseEnter={(e) => {
                  setHoveredId(n.id);
                  if (n.kind === 'anchor') return;
                  const rect = containerRef.current?.getBoundingClientRect();
                  setHoverInfo({
                    x: e.clientX - (rect?.left || 0),
                    y: e.clientY - (rect?.top || 0),
                    title:
                      n.entity.kind === 'funder_group'
                        ? n.entity.funderName
                        : n.entity.kind === 'opportunity'
                          ? n.entity.item.title
                          : n.entity.kind === 'project'
                            ? n.entity.item.title
                            : n.label,
                    subtitle:
                      n.kind === 'funder_group'
                        ? `${n.oppCount} grant call${n.oppCount === 1 ? '' : 's'} · Click to inspect or expand`
                        : n.kind === 'opportunity'
                          ? 'Funding opportunity (Grants.gov)'
                          : n.kind === 'project'
                            ? 'Research project (ASEH sample)'
                            : n.kind === 'scientist'
                              ? 'Public source-linked researcher'
                              : n.kind === 'question'
                                ? 'Local proposed research question'
                                : n.kind === 'publication'
                                  ? 'Live OpenAlex publication (CC0)'
                                  : n.kind === 'cofunder'
                                    ? 'Portfolio-overlapping funder'
                                    : 'Institution (ASEH sample)',
                    match: n.match,
                    deadline: n.deadline,
                    amountLabel: n.amount ? `${perspective === 'scientist' ? 'Max' : 'Award'}: ${formatMoney(n.amount, n.currency)}` : n.kind === 'funder_group' || n.kind === 'opportunity' ? 'Amount not reported' : undefined,
                  });
                }}
                onMouseMove={(e) => {
                  if (n.kind === 'anchor') return;
                  const rect = containerRef.current?.getBoundingClientRect();
                  setHoverInfo((prev) =>
                    prev ? { ...prev, x: e.clientX - (rect?.left || 0), y: e.clientY - (rect?.top || 0) } : null
                  );
                }}
                onMouseLeave={() => {
                  setHoveredId(null);
                  setHoverInfo(null);
                }}
                onClick={() => {
                  if (n.kind === 'funder_group' && onToggleExpandOrg && n.entity.kind === 'funder_group' && n.oppCount && n.oppCount > 1 && expandedOrgs.has(n.entity.funderName)) {
                    onToggleExpandOrg(n.entity.funderName);
                  }
                  onSelectEntity(n.entity);
                }}
                onDoubleClick={() => {
                  if (n.kind === 'funder_group' && onToggleExpandOrg && n.entity.kind === 'funder_group') {
                    onToggleExpandOrg(n.entity.funderName);
                  }
                }}
              >
                {renderNodeGlyph(n)}
              </g>
            ))}
          </g>
        </g>
      </svg>

      {/* Top-right Zoom & Scale HUD */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5">
        {perspective === 'scientist' && (
          <div className="flex items-center p-0.5 rounded-md bg-white/90 dark:bg-[#141C26]/90 border border-[#E2DFD7] dark:border-[#243040] backdrop-blur-sm">
            <button
              type="button"
              onClick={() => setTimeScaleMode('compressed')}
              className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                timeScaleMode === 'compressed'
                  ? 'bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016]'
                  : 'text-[#53606E] dark:text-[#94A3B8] hover:text-[#141C24] dark:hover:text-white'
              }`}
            >
              Compressed
            </button>
            <button
              type="button"
              onClick={() => setTimeScaleMode('linear')}
              className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                timeScaleMode === 'linear'
                  ? 'bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016]'
                  : 'text-[#53606E] dark:text-[#94A3B8] hover:text-[#141C24] dark:hover:text-white'
              }`}
            >
              Linear 1y
            </button>
          </div>
        )}
        <div className="flex items-center rounded-md bg-white/90 dark:bg-[#141C26]/90 border border-[#E2DFD7] dark:border-[#243040] backdrop-blur-sm overflow-hidden">
          <button
            type="button"
            onClick={() => handleZoom(1.22)}
            aria-label="Zoom in"
            className="p-1.5 text-[#334155] dark:text-[#CBD5E1] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(0.82)}
            aria-label="Zoom out"
            className="p-1.5 text-[#334155] dark:text-[#CBD5E1] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] border-x border-[#E2DFD7] dark:border-[#243040]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset view"
            className="p-1.5 text-[#334155] dark:text-[#CBD5E1] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowLegend((s) => !s)}
          aria-expanded={showLegend}
          aria-label={showLegend ? 'Collapse legend' : 'Open legend'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/90 dark:bg-[#141C26]/90 border border-[#E2DFD7] dark:border-[#243040] text-[11px] font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
        >
          {showLegend ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>Legend</span>
        </button>
      </div>

      {/* Bottom-left collapsible visual encoding legend */}
      <div
        aria-hidden={!showLegend}
        className={`absolute bottom-3 left-3 max-w-[340px] grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          showLegend ? 'grid-rows-[1fr] opacity-100 pointer-events-auto' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          <div className="rounded-md bg-white/92 dark:bg-[#111822]/92 border border-[#E2DFD7] dark:border-[#243040] backdrop-blur-sm px-3 py-2.5 text-[10.5px] text-[#334155] dark:text-[#CBD5E1]">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1.5">
            Visual Encoding Key
          </div>
          <div className="space-y-1.5">
            <div>
              <div className="flex items-center justify-between text-[10px] mb-1">
                <span>Color · Compatibility</span>
                <span className="font-mono text-[#64748B] dark:text-[#8B9BB0]">Not success probability</span>
              </div>
              <div
                className="h-2 rounded-full w-full"
                style={{
                  background: isDark
                    ? 'linear-gradient(90deg, #F87171 0%, #FB923C 25%, #FACC15 50%, #84CC16 75%, #16A34A 100%)'
                    : 'linear-gradient(90deg, #B91C1C 0%, #EA580C 25%, #CA8A04 50%, #65A30D 75%, #14532D 100%)',
                }}
              />
              <div className="flex justify-between font-mono text-[9px] text-[#64748B] dark:text-[#8B9BB0] mt-0.5">
                <span>Weak</span>
                <span>Moderate</span>
                <span>Strong</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-[#E8E5DD] dark:border-[#1E293B] text-[10px]">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-[1.5px] bg-[#64748B]" /> Small award
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-[5px] rounded-full bg-[#64748B]" /> Large award
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-[1.5px] border-dotted border-[#64748B]" /> Unknown amt
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 border-t-[1.5px] border-dashed border-[#64748B]" /> Forecast / non-funding
              </span>
            </div>
            {perspective === 'scientist' && (
              <div className="text-[9.5px] text-[#64748B] dark:text-[#8B9BB0] leading-snug pt-0.5">
                Vertical distance encodes days remaining until deadline. Gray indicates insufficient data.
              </div>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Bottom-right snapshot provenance hint */}
      <div className="hidden sm:flex absolute bottom-3 right-3 items-center gap-1.5 text-[10px] font-mono text-[#64748B] dark:text-[#8B9BB0] bg-white/85 dark:bg-[#111822]/85 px-2.5 py-1 rounded border border-[#E2DFD7] dark:border-[#243040]">
        <Info className="w-3 h-3 shrink-0" />
        <span>
          {perspective === 'scientist'
            ? `${scoredOpps.length.toLocaleString('en-US')} open/forecast calls · click node to inspect`
            : `${scoredProjects.length.toLocaleString('en-US')} scored sample projects · non-temporal`}
        </span>
      </div>

      {/* Hover Tooltip */}
      {hoverInfo && (
        <div
          className="absolute z-30 pointer-events-none max-w-[280px] rounded-md bg-[#141C24] dark:bg-[#F1F5F9] text-[#F6F5F0] dark:text-[#0B1016] px-3 py-2 text-[11.5px] shadow-lg"
          style={{
            left: Math.min(hoverInfo.x + 14, (containerRef.current?.clientWidth || 900) - 295),
            top: Math.max(10, hoverInfo.y - 12),
          }}
        >
          <div className="font-semibold leading-snug">{hoverInfo.title}</div>
          <div className="text-[10px] opacity-75 mt-0.5">{hoverInfo.subtitle}</div>
          <div className="mt-1.5 pt-1.5 border-t border-white/15 dark:border-black/15 space-y-0.5 font-mono text-[10px] tabular-nums">
            {hoverInfo.match && (
              <div>
                Compatibility:{' '}
                <strong>{hoverInfo.match.score !== null ? `${hoverInfo.match.score}/100` : 'Insufficient info'}</strong>
                {' · '}
                {hoverInfo.match.label}
              </div>
            )}
            {hoverInfo.amountLabel && <div>{hoverInfo.amountLabel}</div>}
            {hoverInfo.deadline && <div>{hoverInfo.deadline.exactLabel}</div>}
          </div>
        </div>
      )}
    </div>
  );
};
