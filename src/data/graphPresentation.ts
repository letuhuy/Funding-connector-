import type { UniverseLayout, UniverseNodeRecord } from './universeLayout';
export type UnclassifiedDisplay = 'subdued' | 'all' | 'hidden';
export const isUnclassifiedDisplay = (v: unknown): v is UnclassifiedDisplay => v === 'subdued' || v === 'all' || v === 'hidden';

/** Presentation-only projection. Full data, semantic classification, text search, counts and provenance remain untouched. */
export function projectGraphPresentation(layout: UniverseLayout, mode: UnclassifiedDisplay, reveal: ReadonlySet<string> = new Set()): UniverseLayout {
  if (mode === 'all') return layout;
  const hiddenIds = new Set<string>();
  for (const p of layout.projects) if (mode === 'hidden' && p.classification.primaryId === 'unclassified' && !reveal.has(p.id)) hiddenIds.add(p.id);
  // Preserve all underlying source links; hidden endpoints only omit segments from the drawing.
  const dim = (n: UniverseNodeRecord): UniverseNodeRecord => {
    if (n.classification.primaryId !== 'unclassified' || reveal.has(n.id)) return n;
    return {...n, size:n.size * (n.kind === 'project' ? .65 : .8), presentationOpacity:n.kind === 'project' ? .23 : .42,
      classification:{...n.classification,subShade:'#39485D',primaryColor:'#64748B'}};
  };
  const projects = layout.projects.filter(p=>!hiddenIds.has(p.id)).map(dim);
  const keepCluster = mode !== 'hidden' || projects.some(p=>p.classification.primaryId==='unclassified');
  const clusters = layout.clusters.filter(c=>c.id!=='unclassified'||keepCluster).map(c=>c.id==='unclassified'?{...c,color:'#455469',shortLabel:'Unclassified · status',radius:c.radius*.65}:c);
  const subclusters = layout.subclusters.filter(c=>c.clusterId!=='unclassified'||keepCluster).map(c=>c.clusterId==='unclassified'?{...c,color:'#39485D',radius:c.radius*.65}:c);
  const edge = <T extends {disciplineId:string;color:string;endpointIds:[string,string]}>(rows:T[]):T[] => rows
    .filter(e=>!e.endpointIds.some(id=>hiddenIds.has(id))).map(e=>e.disciplineId==='unclassified' && !e.endpointIds.some(id=>reveal.has(id))?{...e,color:'#29384B'}:e);
  return {...layout,projects,clusters,subclusters,funders:layout.funders.map(dim),scientists:layout.scientists.map(dim),institutions:layout.institutions.map(dim),
    projectPosById:new Map([...layout.projectPosById].filter(([id])=>!hiddenIds.has(id))),
    multiSegments:layout.multiSegments.filter(s=>!hiddenIds.has(s.parentId)),
    multiBridgeLines:layout.multiBridgeLines.filter(s=>!hiddenIds.has(s.projectId)),
    edges:{funding:edge(layout.edges.funding),scientist:edge(layout.edges.scientist),institution:edge(layout.edges.institution),opportunity:edge(layout.edges.opportunity)},
    nodeCountByKind:{...layout.nodeCountByKind,project:projects.length},
  };
}
