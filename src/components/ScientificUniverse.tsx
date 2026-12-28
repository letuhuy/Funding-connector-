import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  Landmark,
  Grid,
  Compass,
} from 'lucide-react';
import type {
  AsehDataset,
  FunderProfile,
  MatchWeights,
  PublicationEntity,
  ScientistProfile,
  ScientificQuestion,
  SelectedEntity,
  UserPerspective,
} from '../types/commons';
import {
  buildQuestionPositions,
  buildUniverseLayout,
  type UniverseNodeRecord,
  type Vec3,
} from '../data/universeLayout';
import {
  matchFunderToProject,
  matchScientistToOpportunity,
} from '../data/matchingEngine';

export interface UniverseLayers {
  funders: boolean;
  projects: boolean;
  scientists: boolean;
  institutions: boolean;
  opportunities: boolean;
  publications: boolean;
  questions: boolean;
}

interface ScientificUniverseProps {
  dataset: AsehDataset;
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  weights: MatchWeights;
  localQuestions: ScientificQuestion[];
  livePublications: PublicationEntity[];
  pubLoading: boolean;
  layers: UniverseLayers;
  onToggleLayer: (layer: keyof UniverseLayers) => void;
  onSelectEntity: (entity: SelectedEntity) => void;
  onLaunchPerspective: (perspective: UserPerspective) => void;
  onSwitchTo2D: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  isReturningFromNetwork?: boolean;
}

type LodLevel = 'global' | 'intermediate' | 'detailed' | 'local';

// Pre-allocated math helpers (zero GC inside animation loop)
const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _projVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function isWebGLAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ok = !!gl;
    if (gl && 'getExtension' in gl) {
      (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    }
    return ok;
  } catch {
    return false;
  }
}

interface ProjectedLabel {
  id: string;
  text: string;
  sub?: string;
  x: number;
  y: number;
  kind: 'cluster' | 'funder' | 'beacon';
  opacity: number;
}

export const ScientificUniverse: React.FC<ScientificUniverseProps> = ({
  dataset,
  scientistProfile,
  funderProfile,
  weights,
  localQuestions,
  livePublications,
  pubLoading,
  layers,
  onToggleLayer,
  onSelectEntity,
  onLaunchPerspective,
  onSwitchTo2D,
  reducedMotion,
  onToggleReducedMotion,
  isReturningFromNetwork,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [lod, setLod] = useState<LodLevel>('global');
  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [hoveredNode, setHoveredNode] = useState<{
    x: number;
    y: number;
    record: UniverseNodeRecord;
  } | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [transitionState, setTransitionState] = useState<{
    active: boolean;
    perspective: UserPerspective | null;
    stage: string;
  }>({ active: false, perspective: null, stage: '' });

  // Deterministic precomputed 3D coordinates for ALL loaded ASEH records
  const layout = useMemo(() => buildUniverseLayout(dataset), [dataset]);
  const questionNodes = useMemo(
    () => buildQuestionPositions(localQuestions, layout.clusters),
    [localQuestions, layout.clusters]
  );

  // Live OpenAlex publication positions arranged in a refined outer silver-white halo
  const publicationNodes = useMemo<UniverseNodeRecord[]>(() => {
    return livePublications.map((pub, idx) => {
      const ang = (idx / Math.max(1, livePublications.length)) * Math.PI * 2 + 0.4;
      const r = 46 + (idx % 2) * 14;
      return {
        id: pub.id,
        kind: 'publication',
        label: pub.title,
        subtitle: `${pub.authors[0] || 'Author'} · ${pub.year || 'n.d.'} · OpenAlex (CC0 live)`,
        pos: { x: Math.cos(ang) * r, y: 26 + (idx % 3) * 4, z: Math.sin(ang) * r },
        size: 0.72,
        clusterId: 'climate-earth',
        discipline: pub.concepts[0] || 'OpenAlex',
        amount: null,
        currency: null,
        searchText: `${pub.title} ${pub.authors.join(' ')} ${pub.concepts.join(' ')}`.toLowerCase(),
        entity: { kind: 'publication', item: pub },
      };
    });
  }, [livePublications]);

  // Quick search matches across all records
  const searchResults = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: UniverseNodeRecord[] = [];
    const pool: UniverseNodeRecord[] = [
      ...layout.funders,
      ...layout.opportunities,
      ...layout.projects,
      ...layout.scientists,
      ...layout.institutions,
      ...questionNodes,
    ];
    for (const r of pool) {
      if (r.searchText.includes(q)) {
        out.push(r);
        if (out.length >= 12) break;
      }
    }
    return out;
  }, [layout, questionNodes, searchText]);

  // Mutable refs for Three.js scene loop (prevents tearing down WebGL on React UI updates)
  const sceneApiRef = useRef<{
    flyTo: (pos: Vec3, target?: Vec3, durationMs?: number) => void;
    resetCamera: () => void;
    triggerPerspectiveTransition: (p: UserPerspective) => void;
    updateLayers: (l: UniverseLayers) => void;
    updateQuestions: (qs: UniverseNodeRecord[]) => void;
    updatePublications: (pubs: UniverseNodeRecord[]) => void;
  } | null>(null);

  const onSelectRef = useRef(onSelectEntity);
  onSelectRef.current = onSelectEntity;
  const onLaunchRef = useRef(onLaunchPerspective);
  onLaunchRef.current = onLaunchPerspective;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const sciProfileRef = useRef(scientistProfile);
  sciProfileRef.current = scientistProfile;
  const funProfileRef = useRef(funderProfile);
  funProfileRef.current = funderProfile;
  const weightsRef = useRef(weights);
  weightsRef.current = weights;

  // Initialize Three.js WebGL scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060a13);
    scene.fog = new THREE.FogExp2(0x060a13, 0.0024);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 650);
    const defaultCamPos = new THREE.Vector3(0, 62, isReturningFromNetwork ? 105 : 158);
    const defaultTarget = new THREE.Vector3(0, 0, 0);
    camera.position.copy(defaultCamPos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    // Mandatory studio environment reflection so antique-gold hubs gleam authentically
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Warm/cool 3-point celestial observatory lighting
    const hemi = new THREE.HemisphereLight(0x88b8ff, 0x0a1020, 0.95);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffe6bd, 2.2);
    keyLight.position.set(85, 110, 90);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x5292ff, 1.1);
    rimLight.position.set(-90, -40, -100);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 16;
    controls.maxDistance = 285;
    controls.enablePan = true;
    controls.target.copy(defaultTarget);
    controls.update();

    // Subtle astronomical equatorial reference rings (no cluttered glowing particles)
    const gridGroup = new THREE.Group();
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x3b4f70,
      transparent: true,
      opacity: 0.24,
    });
    for (const radius of [36, 66, 98]) {
      const segs = 128;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, -34, Math.sin(a) * radius));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      gridGroup.add(new THREE.Line(g, ringMat));
    }
    scene.add(gridGroup);

    // Subtle discipline constellation halo rings
    const haloGroup = new THREE.Group();
    layout.clusters.forEach((c) => {
      const rGeo = new THREE.RingGeometry(c.radius * 0.88, c.radius * 0.91, 48);
      const rMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(c.color),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: c.id === 'unclassified' ? 0.05 : 0.08,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.position.set(c.center.x, c.center.y, c.center.z);
      ring.rotation.x = Math.PI / 2;
      haloGroup.add(ring);
    });
    scene.add(haloGroup);

    // ==========================
    // INSTANCED NODE LAYERS
    // ==========================
    const pickables: THREE.Object3D[] = [];

    // 1. Funders — Composite Antique Gold nodes (brushed gold core + subtle orbital brass ring)
    const funderGroup = new THREE.Group();
    const funderGeo = new THREE.SphereGeometry(1, 20, 16);
    const funderMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.86,
      roughness: 0.24,
      emissive: 0x4a3408,
      emissiveIntensity: 0.55,
    });
    const funderMesh = new THREE.InstancedMesh(funderGeo, funderMat, Math.max(1, layout.funders.length));
    funderMesh.userData = { layerKind: 'funder', records: layout.funders };
    const funderRingGeo = new THREE.TorusGeometry(1.42, 0.06, 8, 32);
    const funderRingMat = new THREE.MeshStandardMaterial({
      color: 0xf1d274,
      metalness: 0.92,
      roughness: 0.18,
      transparent: true,
      opacity: 0.72,
    });
    const funderRingMesh = new THREE.InstancedMesh(funderRingGeo, funderRingMat, Math.max(1, layout.funders.length));

    layout.funders.forEach((f, i) => {
      _tmpPos.set(f.pos.x, f.pos.y, f.pos.z);
      _tmpQuat.identity();
      _tmpScale.setScalar(f.size);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      funderMesh.setMatrixAt(i, _tmpMat4);

      _tmpQuat.setFromEuler(new THREE.Euler(Math.PI * 0.42, i * 0.3, 0));
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      funderRingMesh.setMatrixAt(i, _tmpMat4);
    });
    funderMesh.instanceMatrix.needsUpdate = true;
    funderMesh.computeBoundingSphere();
    funderRingMesh.instanceMatrix.needsUpdate = true;
    funderRingMesh.computeBoundingSphere();
    funderGroup.add(funderMesh, funderRingMesh);
    scene.add(funderGroup);
    pickables.push(funderMesh);

    // 2. Research Projects — Luminous Blue InstancedMesh (ALL 6,728 real stratified records!)
    const projectGeo = new THREE.SphereGeometry(1, 10, 8);
    const projectMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.12,
      emissive: 0x0c2c5a,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.92,
    });
    const projectMesh = new THREE.InstancedMesh(projectGeo, projectMat, Math.max(1, layout.projects.length));
    projectMesh.userData = { layerKind: 'project', records: layout.projects };
    const projectBaseColors: THREE.Color[] = [];
    layout.projects.forEach((p, i) => {
      _tmpPos.set(p.pos.x, p.pos.y, p.pos.z);
      _tmpQuat.identity();
      _tmpScale.setScalar(p.size);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      projectMesh.setMatrixAt(i, _tmpMat4);

      // Luminous blue tint slightly brighter for documented higher funding / active awards
      const isMissing = p.discipline === 'Unclassified' || p.discipline === 'Unknown';
      const base = isMissing ? new THREE.Color(0x4b74a8) : new THREE.Color(0x52a8ff);
      if (p.amount && p.amount > 500_000) base.lerp(new THREE.Color(0xa6d8ff), 0.35);
      projectBaseColors.push(base);
      projectMesh.setColorAt(i, base);
    });
    projectMesh.instanceMatrix.needsUpdate = true;
    if (projectMesh.instanceColor) projectMesh.instanceColor.needsUpdate = true;
    projectMesh.computeBoundingSphere();
    scene.add(projectMesh);
    pickables.push(projectMesh);

    // 3. Scientists — Emerald Green InstancedMesh (ALL 3,827 real researchers!)
    const sciGeo = new THREE.SphereGeometry(1, 8, 6);
    const sciMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.38,
      metalness: 0.1,
      emissive: 0x064e3b,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0,
    });
    const sciMesh = new THREE.InstancedMesh(sciGeo, sciMat, Math.max(1, layout.scientists.length));
    sciMesh.userData = { layerKind: 'scientist', records: layout.scientists };
    layout.scientists.forEach((s, i) => {
      _tmpPos.set(s.pos.x, s.pos.y, s.pos.z);
      _tmpQuat.identity();
      _tmpScale.setScalar(s.size);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      sciMesh.setMatrixAt(i, _tmpMat4);
    });
    sciMesh.instanceMatrix.needsUpdate = true;
    sciMesh.computeBoundingSphere();
    sciMesh.visible = false;
    scene.add(sciMesh);
    pickables.push(sciMesh);

    // 4. Institutions — Muted Violet Octahedra InstancedMesh (ALL 1,439 real organizations!)
    const instGeo = new THREE.OctahedronGeometry(1, 0);
    const instMat = new THREE.MeshStandardMaterial({
      color: 0x9b87d8,
      roughness: 0.42,
      metalness: 0.25,
      emissive: 0x2e2152,
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0,
    });
    const instMesh = new THREE.InstancedMesh(instGeo, instMat, Math.max(1, layout.institutions.length));
    instMesh.userData = { layerKind: 'institution', records: layout.institutions };
    layout.institutions.forEach((o, i) => {
      _tmpPos.set(o.pos.x, o.pos.y, o.pos.z);
      _tmpQuat.identity();
      _tmpScale.setScalar(o.size);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      instMesh.setMatrixAt(i, _tmpMat4);
    });
    instMesh.instanceMatrix.needsUpdate = true;
    instMesh.computeBoundingSphere();
    instMesh.visible = false;
    scene.add(instMesh);
    pickables.push(instMesh);

    // 5. Funding Opportunities — Warm Amber Diamonds InstancedMesh (ALL 1,172 Grants.gov calls!)
    const oppGeo = new THREE.OctahedronGeometry(1, 0);
    const oppMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.55,
      emissive: 0x5c3705,
      emissiveIntensity: 0.52,
      transparent: true,
      opacity: 0,
    });
    const oppMesh = new THREE.InstancedMesh(oppGeo, oppMat, Math.max(1, layout.opportunities.length));
    oppMesh.userData = { layerKind: 'opportunity', records: layout.opportunities };
    const oppBaseColors: THREE.Color[] = [];
    layout.opportunities.forEach((op, i) => {
      _tmpPos.set(op.pos.x, op.pos.y, op.pos.z);
      _tmpQuat.setFromEuler(new THREE.Euler(0, i * 0.4, 0));
      _tmpScale.setScalar(op.size);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      oppMesh.setMatrixAt(i, _tmpMat4);
      const col = new THREE.Color(0xf5b342);
      oppBaseColors.push(col);
      oppMesh.setColorAt(i, col);
    });
    oppMesh.instanceMatrix.needsUpdate = true;
    if (oppMesh.instanceColor) oppMesh.instanceColor.needsUpdate = true;
    oppMesh.computeBoundingSphere();
    oppMesh.visible = false;
    scene.add(oppMesh);
    pickables.push(oppMesh);

    // 6. Dynamic Questions group & Publications group (silver-white)
    const questionGroup = new THREE.Group();
    const pubGroup = new THREE.Group();
    scene.add(questionGroup, pubGroup);

    // Personal transition beacon node (hidden until transition starts!)
    const beaconGroup = new THREE.Group();
    const beaconCore = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 24, 24),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x22c55e,
        emissiveIntensity: 1.4,
        roughness: 0.15,
        metalness: 0.5,
      })
    );
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.8, 0.14, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0x86efac, transparent: true, opacity: 0.85 })
    );
    beaconGroup.add(beaconCore, beaconRing);
    beaconGroup.visible = false;
    scene.add(beaconGroup);

    // ==========================
    // DOCUMENTED RELATIONSHIP LINES (Single-draw-call BufferGeometry per layer)
    // ==========================
    const buildLineSegments = (
      pairs: Array<{ from: Vec3; to: Vec3; colorHex?: number; strength?: number }>,
      defaultColor: number,
      opacity: number
    ) => {
      const count = pairs.length;
      const positions = new Float32Array(count * 6);
      const colors = new Float32Array(count * 6);
      const baseCol = new THREE.Color(defaultColor);
      pairs.forEach((p, i) => {
        const o = i * 6;
        positions[o] = p.from.x;
        positions[o + 1] = p.from.y;
        positions[o + 2] = p.from.z;
        positions[o + 3] = p.to.x;
        positions[o + 4] = p.to.y;
        positions[o + 5] = p.to.z;

        const c = p.colorHex ? new THREE.Color(p.colorHex) : baseCol;
        const mult = p.strength ? 0.55 + p.strength * 0.65 : 1;
        colors[o] = Math.min(1, c.r * mult);
        colors[o + 1] = Math.min(1, c.g * mult);
        colors[o + 2] = Math.min(1, c.b * mult);
        // Subtle gold->blue gradient on funding edges
        colors[o + 3] = Math.min(1, (defaultColor === 0x9b8248 ? 0.25 : c.r) * mult);
        colors[o + 4] = Math.min(1, (defaultColor === 0x9b8248 ? 0.52 : c.g) * mult);
        colors[o + 5] = Math.min(1, (defaultColor === 0x9b8248 ? 0.88 : c.b) * mult);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      return new THREE.LineSegments(geo, mat);
    };

    const fundingLines = buildLineSegments(layout.edges.funding, 0x9b8248, 0.14);
    const scientistLines = buildLineSegments(layout.edges.scientist, 0x10b981, 0);
    scientistLines.visible = false;
    const institutionLines = buildLineSegments(layout.edges.institution, 0x8b75d6, 0);
    institutionLines.visible = false;
    const opportunityLines = buildLineSegments(layout.edges.opportunity, 0xf5b342, 0);
    opportunityLines.visible = false;
    scene.add(fundingLines, scientistLines, institutionLines, opportunityLines);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Dynamic rebuild helpers for local Questions & Live OpenAlex Publications
    const rebuildGroup = (group: THREE.Group, records: UniverseNodeRecord[], isPub: boolean) => {
      while (group.children.length > 0) {
        const c = group.children.pop() as THREE.Mesh;
        if (c.geometry) c.geometry.dispose();
        if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
      }
      records.forEach((rec) => {
        const geo = isPub ? new THREE.SphereGeometry(rec.size, 12, 12) : new THREE.IcosahedronGeometry(rec.size, 0);
        const mat = isPub
          ? new THREE.MeshStandardMaterial({
              color: 0xe2e8f0,
              emissive: 0x94a3b8,
              emissiveIntensity: 0.45,
              roughness: 0.2,
              metalness: 0.35,
            })
          : new THREE.MeshStandardMaterial({
              color: 0x67e8f9,
              emissive: 0x0e7490,
              emissiveIntensity: 0.6,
              wireframe: true,
            });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(rec.pos.x, rec.pos.y, rec.pos.z);
        mesh.userData = { directRecord: rec };
        group.add(mesh);
      });
    };

    // Camera transition state & on-demand coalesced rendering
    let targetCamPos: THREE.Vector3 | null = null;
    let targetLookAt: THREE.Vector3 | null = null;
    let transitionTimer = 0;
    let activePerspectiveAnim: UserPerspective | null = null;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    let lastLabelUpdate = 0;
    const updateProjectedLabels = (currentDist: number) => {
      const now = performance.now();
      if (now - lastLabelUpdate < 65) return;
      lastLabelUpdate = now;

      const nextLod: LodLevel =
        currentDist > 145 ? 'global' : currentDist > 88 ? 'intermediate' : currentDist > 42 ? 'detailed' : 'local';
      setLod((prev) => (prev === nextLod ? prev : nextLod));

      const w = container.clientWidth;
      const h = container.clientHeight;
      const out: ProjectedLabel[] = [];

      // Cluster labels visible at global & intermediate zoom
      if (currentDist > 68) {
        for (const c of layout.clusters) {
          _projVec.set(c.center.x, c.center.y + 12, c.center.z).project(camera);
          if (_projVec.z < 1 && Math.abs(_projVec.x) < 1.05 && Math.abs(_projVec.y) < 1.05) {
            out.push({
              id: `cl:${c.id}`,
              text: c.label,
              sub: `${c.projectCount.toLocaleString('en-US')} projects`,
              x: ((_projVec.x + 1) / 2) * w,
              y: ((-_projVec.y + 1) / 2) * h,
              kind: 'cluster',
              opacity: Math.min(1, (currentDist - 60) / 55) * 0.85,
            });
          }
        }
      }

      // Top funder hub labels appear progressively as you zoom closer
      if (layersRef.current.funders && currentDist < 170) {
        const limit = currentDist < 65 ? 16 : 8;
        for (let i = 0; i < Math.min(limit, layout.funders.length); i++) {
          const f = layout.funders[i];
          _projVec.set(f.pos.x, f.pos.y + f.size + 1.8, f.pos.z).project(camera);
          if (_projVec.z < 1 && _projVec.x > -0.95 && _projVec.x < 0.95 && _projVec.y > -0.95 && _projVec.y < 0.95) {
            out.push({
              id: `fl:${f.id}`,
              text: f.label.length > 26 ? `${f.label.slice(0, 25)}…` : f.label,
              x: ((_projVec.x + 1) / 2) * w,
              y: ((-_projVec.y + 1) / 2) * h,
              kind: 'funder',
              opacity: Math.min(0.92, (175 - currentDist) / 60),
            });
          }
        }
      }

      // Beacon label during perspective transition
      if (beaconGroup.visible) {
        _projVec.copy(beaconGroup.position);
        _projVec.y += 5;
        _projVec.project(camera);
        if (_projVec.z < 1) {
          out.push({
            id: 'beacon',
            text: activePerspectiveAnim === 'funder' ? funProfileRef.current.name : sciProfileRef.current.name,
            sub: 'Entering personalized network…',
            x: ((_projVec.x + 1) / 2) * w,
            y: ((-_projVec.y + 1) / 2) * h,
            kind: 'beacon',
            opacity: 1,
          });
        }
      }

      setLabels(out);
    };

    const renderFrame = (dt: number) => {
      let keepAnimating = false;

      // Smoothly animate layer opacities without disrupting spatial layout
      const targetLayerOpacity = (on: boolean, maxOp: number) => (on ? maxOp : 0);
      const dampOp = (mat: { opacity: number }, target: number, visibleObj: THREE.Object3D) => {
        const next = reducedMotionRef.current ? target : THREE.MathUtils.damp(mat.opacity, target, 6.5, dt);
        if (Math.abs(next - target) > 0.01) {
          mat.opacity = next;
          keepAnimating = true;
        } else {
          mat.opacity = target;
        }
        visibleObj.visible = mat.opacity > 0.015;
      };

      const l = layersRef.current;
      dampOp(funderMat, targetLayerOpacity(l.funders, 1), funderGroup);
      funderRingMat.opacity = l.funders ? Math.min(0.72, funderMat.opacity) : 0;
      dampOp(projectMat, targetLayerOpacity(l.projects, 0.92), projectMesh);
      dampOp(fundingLines.material as THREE.LineBasicMaterial, l.funders && l.projects ? 0.14 : 0, fundingLines);
      dampOp(sciMat, targetLayerOpacity(l.scientists, 0.92), sciMesh);
      dampOp(scientistLines.material as THREE.LineBasicMaterial, l.scientists ? 0.16 : 0, scientistLines);
      dampOp(instMat, targetLayerOpacity(l.institutions, 0.92), instMesh);
      dampOp(institutionLines.material as THREE.LineBasicMaterial, l.institutions ? 0.14 : 0, institutionLines);
      dampOp(oppMat, targetLayerOpacity(l.opportunities, 0.95), oppMesh);
      dampOp(opportunityLines.material as THREE.LineBasicMaterial, l.opportunities ? 0.18 : 0, opportunityLines);
      questionGroup.visible = l.questions;
      pubGroup.visible = l.publications;

      // Smooth camera transition damping
      if (targetCamPos && targetLookAt) {
        const lambda = reducedMotionRef.current ? 40 : 3.4;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetLookAt.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookAt.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookAt.z, lambda, dt);

        if (camera.position.distanceTo(targetCamPos) < 0.8 && controls.target.distanceTo(targetLookAt) < 0.6) {
          camera.position.copy(targetCamPos);
          controls.target.copy(targetLookAt);
          targetCamPos = null;
          targetLookAt = null;
        } else {
          keepAnimating = true;
        }
      }

      // Perspective cinematic sequence timer
      if (activePerspectiveAnim) {
        transitionTimer += dt;
        beaconRing.rotation.z += dt * 1.4;
        beaconRing.rotation.x = Math.PI * 0.35 + Math.sin(transitionTimer * 2) * 0.25;
        keepAnimating = true;
        if (transitionTimer > 0.7 && transitionTimer < 1.6) {
          setTransitionState({
            active: true,
            perspective: activePerspectiveAnim,
            stage:
              activePerspectiveAnim === 'scientist'
                ? 'Navigating toward your matched funding community…'
                : 'Converging on mission-aligned research portfolios…',
          });
        }
        if (transitionTimer >= 2.05) {
          const targetP = activePerspectiveAnim;
          activePerspectiveAnim = null;
          setTransitionState({ active: false, perspective: null, stage: '' });
          onLaunchRef.current(targetP);
        }
      }

      controls.update();
      renderer.render(scene, camera);
      updateProjectedLabels(camera.position.distanceTo(controls.target));
      return keepAnimating;
    };

    let lastTime = performance.now();
    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.06, Math.max(0.004, (now - lastTime) / 1000));
        lastTime = now;
        renderDirty = false;
        const more = renderFrame(dt);
        const done = () => {
          renderBusy = false;
          if (more || renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    // Cancel scripted camera fly-to when user takes control
    controls.addEventListener('start', () => {
      targetCamPos = null;
      targetLookAt = null;
    });
    controls.addEventListener('change', requestRender);

    // If returning from My Network, smoothly zoom back out to the full universe!
    if (isReturningFromNetwork && !reducedMotionRef.current) {
      targetCamPos = new THREE.Vector3(0, 62, 158);
      targetLookAt = new THREE.Vector3(0, 0, 0);
    }

    // Raycasting (click & throttled hover with drag guard so orbiting never triggers drawer!)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverTs = 0;

    const getHitRecord = (ev: PointerEvent): UniverseNodeRecord | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const activeTargets: THREE.Object3D[] = [
        ...pickables.filter((p) => p.visible),
        ...(questionGroup.visible ? questionGroup.children : []),
        ...(pubGroup.visible ? pubGroup.children : []),
      ];
      const hits = raycaster.intersectObjects(activeTargets, false);
      if (!hits.length) return null;
      const first = hits[0];
      if (first.object.userData?.directRecord) {
        return first.object.userData.directRecord as UniverseNodeRecord;
      }
      const records = first.object.userData?.records as UniverseNodeRecord[] | undefined;
      if (records && typeof first.instanceId === 'number' && records[first.instanceId]) {
        return records[first.instanceId];
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return; // dragged to orbit
      const rec = getHitRecord(e);
      if (rec) {
        onSelectRef.current(rec.entity);
        // Subtle focus drift
        targetLookAt = new THREE.Vector3(rec.pos.x, rec.pos.y, rec.pos.z);
        const dir = camera.position.clone().sub(controls.target).normalize();
        const dist = Math.min(58, Math.max(24, camera.position.distanceTo(controls.target) * 0.55));
        targetCamPos = targetLookAt.clone().addScaledVector(dir, dist);
        requestRender();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 60) return;
      lastHoverTs = now;
      const rec = getHitRecord(e);
      if (rec) {
        renderer.domElement.style.cursor = 'pointer';
        const rect = container.getBoundingClientRect();
        setHoveredNode({ x: e.clientX - rect.left, y: e.clientY - rect.top, record: rec });
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredNode(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    // Expose safe imperative API to React HUD
    sceneApiRef.current = {
      flyTo: (pos: Vec3, target?: Vec3) => {
        const tgt = target || pos;
        targetLookAt = new THREE.Vector3(tgt.x, tgt.y, tgt.z);
        targetCamPos = new THREE.Vector3(pos.x + 18, pos.y + 12, pos.z + 28);
        requestRender();
      },
      resetCamera: () => {
        targetCamPos = new THREE.Vector3(0, 62, 158);
        targetLookAt = new THREE.Vector3(0, 0, 0);
        // Restore base colors
        projectBaseColors.forEach((c, i) => projectMesh.setColorAt(i, c));
        if (projectMesh.instanceColor) projectMesh.instanceColor.needsUpdate = true;
        oppBaseColors.forEach((c, i) => oppMesh.setColorAt(i, c));
        if (oppMesh.instanceColor) oppMesh.instanceColor.needsUpdate = true;
        beaconGroup.visible = false;
        requestRender();
      },
      updateLayers: () => {
        requestRender();
      },
      updateQuestions: (qs) => {
        rebuildGroup(questionGroup, qs, false);
        requestRender();
      },
      updatePublications: (pubs) => {
        rebuildGroup(pubGroup, pubs, true);
        requestRender();
      },
      triggerPerspectiveTransition: (p: UserPerspective) => {
        if (reducedMotionRef.current) {
          onLaunchRef.current(p);
          return;
        }
        setTransitionState({
          active: true,
          perspective: p,
          stage:
            p === 'scientist'
              ? 'Highlighting relevant funding opportunities across the ecosystem…'
              : 'Highlighting research projects aligned with your mission…',
        });

        // Compute matched subset centroid & color-highlight relevant galaxies!
        const cx = { x: 0, y: 0, z: 0 };
        let count = 0;
        const dimColor = new THREE.Color(0x162235);
        const hiGreen = new THREE.Color(0x22c55e);

        if (p === 'scientist') {
          oppMesh.visible = true;
          oppMat.opacity = 1;
          layout.opportunities.forEach((op, i) => {
            if (op.entity.kind !== 'opportunity') return;
            const m = matchScientistToOpportunity(sciProfileRef.current, op.entity.item, weightsRef.current);
            if ((m.score ?? 0) >= 52) {
              oppMesh.setColorAt(i, hiGreen);
              cx.x += op.pos.x;
              cx.y += op.pos.y;
              cx.z += op.pos.z;
              count++;
            } else {
              oppMesh.setColorAt(i, dimColor);
            }
          });
          if (oppMesh.instanceColor) oppMesh.instanceColor.needsUpdate = true;
          layout.projects.forEach((proj, i) => {
            const c = projectBaseColors[i].clone().multiplyScalar(0.28);
            projectMesh.setColorAt(i, c);
          });
          if (projectMesh.instanceColor) projectMesh.instanceColor.needsUpdate = true;
          (beaconCore.material as THREE.MeshStandardMaterial).emissive.setHex(0x22c55e);
        } else {
          layout.projects.forEach((proj, i) => {
            if (proj.entity.kind !== 'project') return;
            const m = matchFunderToProject(funProfileRef.current, proj.entity.item, weightsRef.current);
            if ((m.score ?? 0) >= 52) {
              projectMesh.setColorAt(i, hiGreen);
              cx.x += proj.pos.x;
              cx.y += proj.pos.y;
              cx.z += proj.pos.z;
              count++;
            } else {
              projectMesh.setColorAt(i, dimColor);
            }
          });
          if (projectMesh.instanceColor) projectMesh.instanceColor.needsUpdate = true;
          (beaconCore.material as THREE.MeshStandardMaterial).emissive.setHex(0xd4af37);
        }

        const focus = count > 0 ? { x: cx.x / count, y: cx.y / count, z: cx.z / count } : { x: 0, y: 8, z: 0 };
        beaconGroup.position.set(focus.x, p === 'scientist' ? focus.y - 10 : focus.y + 12, focus.z);
        beaconGroup.visible = true;

        targetLookAt = new THREE.Vector3(focus.x, focus.y, focus.z);
        targetCamPos = new THREE.Vector3(focus.x + 12, focus.y + 18, focus.z + 52);
        activePerspectiveAnim = p;
        transitionTimer = 0;
        requestRender();
      },
    };

    // Kick off initial render & dynamic groups
    rebuildGroup(questionGroup, questionNodes, false);
    rebuildGroup(pubGroup, publicationNodes, true);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const m = (obj as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
      });
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [layout, isReturningFromNetwork]);

  // Sync dynamic React updates into the mounted Three.js scene
  useEffect(() => {
    sceneApiRef.current?.updateLayers(layers);
  }, [layers]);

  useEffect(() => {
    sceneApiRef.current?.updateQuestions(questionNodes);
  }, [questionNodes]);

  useEffect(() => {
    sceneApiRef.current?.updatePublications(publicationNodes);
  }, [publicationNodes]);

  // Keyboard shortcut 'H' to toggle Zen/Cinema mode dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') setDockOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Compute accurate visible node & edge counts for data transparency
  const counts = useMemo(() => {
    let visNodes = 0;
    let visEdges = 0;
    if (layers.funders) visNodes += layout.nodeCountByKind.funder;
    if (layers.projects) visNodes += layout.nodeCountByKind.project;
    if (layers.funders && layers.projects) visEdges += layout.edges.funding.length;
    if (layers.scientists) {
      visNodes += layout.nodeCountByKind.scientist;
      visEdges += layout.edges.scientist.length;
    }
    if (layers.institutions) {
      visNodes += layout.nodeCountByKind.institution;
      visEdges += layout.edges.institution.length;
    }
    if (layers.opportunities) {
      visNodes += layout.nodeCountByKind.opportunity;
      visEdges += layout.edges.opportunity.length;
    }
    if (layers.questions) visNodes += questionNodes.length;
    if (layers.publications) visNodes += publicationNodes.length;
    return { visNodes, visEdges };
  }, [layers, layout, questionNodes.length, publicationNodes.length]);

  const layerButtons: Array<{ key: keyof UniverseLayers; label: string; color: string; count: number }> = [
    { key: 'funders', label: 'Funders', color: '#D4AF37', count: layout.nodeCountByKind.funder },
    { key: 'projects', label: 'Projects', color: '#54A6FF', count: layout.nodeCountByKind.project },
    { key: 'scientists', label: 'Scientists', color: '#10B981', count: layout.nodeCountByKind.scientist },
    { key: 'institutions', label: 'Institutions', color: '#9B87D8', count: layout.nodeCountByKind.institution },
    { key: 'opportunities', label: 'Opportunities', color: '#F5B342', count: layout.nodeCountByKind.opportunity },
    { key: 'publications', label: pubLoading ? 'Loading…' : 'Publications', color: '#E2E8F0', count: publicationNodes.length },
    { key: 'questions', label: 'Questions', color: '#67E8F9', count: questionNodes.length },
  ];

  return (
    <div className="relative w-full h-full min-h-[calc(100vh-56px)] bg-[#060A13] overflow-hidden select-none text-[#E7ECF2]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Projected 3D Constellation & Hub Labels */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {labels.map((lb) => (
          <div
            key={lb.id}
            style={{
              transform: `translate(-50%, -100%) translate3d(${lb.x}px, ${lb.y}px, 0)`,
              opacity: lb.opacity,
            }}
            className="absolute top-0 left-0 text-center whitespace-nowrap"
          >
            {lb.kind === 'cluster' && (
              <div>
                <div className="font-serif text-[13px] tracking-wide text-[#DCE7F7] drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                  {lb.text}
                </div>
                {lb.sub && (
                  <div className="font-mono text-[9.5px] text-[#7E96B8] tabular-nums">{lb.sub}</div>
                )}
              </div>
            )}
            {lb.kind === 'funder' && (
              <div className="font-mono text-[10px] font-medium text-[#EBD07A] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                {lb.text}
              </div>
            )}
            {lb.kind === 'beacon' && (
              <div className="px-2.5 py-1 rounded bg-[#081220]/90 border border-[#86EFAC]/50">
                <div className="font-serif text-sm text-white">{lb.text}</div>
                <div className="font-mono text-[10px] text-[#86EFAC]">{lb.sub}</div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Minimal Top-Left Observatory Header & Accurate Coverage Readout (no backdrop blur) */}
      <div className="pointer-events-none absolute top-4 left-4 sm:top-5 sm:left-6 max-w-md space-y-1.5">
        <div className="font-serif text-2xl sm:text-[28px] font-medium leading-tight tracking-tight text-[#F3F6FA]">
          The Scientific Universe
        </div>
        <div className="font-mono text-[10.5px] tabular-nums text-[#8EA2BF] leading-relaxed">
          Snapshot: {dataset.stats.projects.toLocaleString('en-US')} projects · {dataset.stats.scientist.toLocaleString('en-US')} scientists · {dataset.stats.relationships.toLocaleString('en-US')} links
          <br />
          Visible now: {counts.visNodes.toLocaleString('en-US')} nodes · {counts.visEdges.toLocaleString('en-US')} links · Zoom: {lod}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[10.5px] text-[#9BB0CB]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#D4AF37]" /> Funders
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#54A6FF]" /> Projects
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#10B981]" /> Scientists
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#9B87D8]" /> Institutions
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#E2E8F0]" /> Publications
          </span>
        </div>
      </div>

      {/* Transition Banner */}
      {transitionState.active && (
        <div className="pointer-events-none fixed inset-x-0 top-20 flex justify-center z-20 px-4">
          <div className="px-4 py-2 rounded-md bg-[#091220]/95 border border-[#D4AF37]/40 text-xs font-mono text-[#F5EFE0]">
            {transitionState.stage}
          </div>
        </div>
      )}

      {/* Search Popover (when opened from bottom dock) */}
      {searchOpen && (
        <div className="absolute bottom-32 left-1/2 -translate-x-1/2 w-[min(460px,92vw)] rounded-lg bg-[#0A111F]/95 border border-[#243248] p-3 z-20 shadow-2xl">
          <div className="flex items-center gap-2 border-b border-[#1E2A3D] pb-2">
            <Search className="w-3.5 h-3.5 text-[#7E96B8]" />
            <input
              autoFocus
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Find any funder, project, scientist, institution, or call…"
              className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-[#5F7390]"
            />
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchText('');
              }}
              className="text-[11px] font-mono text-[#7E96B8] hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto commons-scroll mt-1.5 divide-y divide-[#182233]">
            {searchText.trim().length < 2 ? (
              <div className="py-3 text-[11px] text-[#6B809E] font-mono">
                Type 2+ characters to jump directly to any loaded ASEH entity.
              </div>
            ) : searchResults.length === 0 ? (
              <div className="py-3 text-[11px] text-[#6B809E]">No matching records found.</div>
            ) : (
              searchResults.map((r) => (
                <button
                  key={`${r.kind}:${r.id}`}
                  type="button"
                  onClick={() => {
                    sceneApiRef.current?.flyTo(r.pos);
                    onSelectEntity(r.entity);
                    setSearchOpen(false);
                  }}
                  className="w-full py-2 text-left hover:bg-[#142034] px-2 rounded transition-colors"
                >
                  <div className="text-xs font-medium text-[#E7ECF2] truncate">{r.label}</div>
                  <div className="font-mono text-[10px] text-[#7E96B8] truncate">
                    {r.kind} · {r.subtitle}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Hover Tooltip */}
      {hoveredNode && !transitionState.active && (
        <div
          className="pointer-events-none absolute z-20 max-w-[270px] rounded-md bg-[#09111E]/95 border border-[#2B3B54] px-3 py-2 text-[11.5px] shadow-xl"
          style={{
            left: Math.min(hoveredNode.x + 14, (mountRef.current?.clientWidth || 1000) - 285),
            top: Math.max(14, hoveredNode.y - 10),
          }}
        >
          <div className="font-semibold text-[#F1F5F9] leading-snug">{hoveredNode.record.label}</div>
          <div className="font-mono text-[10px] text-[#8EA2BF] mt-0.5">{hoveredNode.record.subtitle}</div>
          <div className="text-[10px] text-[#6E84A3] mt-1">Click to inspect source provenance & relationships</div>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion, Zero backdrop-filter) */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 bottom-0 z-20 flex flex-col items-center transition-transform duration-200 max-w-[min(980px,96vw)] w-full ${
          dockOpen ? 'translate-y-0 pb-4' : 'translate-y-[calc(100%-34px)]'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-md bg-[#0B1220]/95 border border-b-0 border-[#243248] text-[10.5px] font-mono text-[#9BB0CB] hover:text-white"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        <div className="w-full rounded-lg bg-[#0A111E]/94 border border-[#243248] px-3.5 py-2.5 flex flex-col gap-2 shadow-2xl">
          {/* Row 1: Two Prominent Perspectives + Quick Utility Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={transitionState.active}
                onClick={() => sceneApiRef.current?.triggerPerspectiveTransition('scientist')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#042318] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5" /> For Scientists
              </button>
              <button
                type="button"
                disabled={transitionState.active}
                onClick={() => sceneApiRef.current?.triggerPerspectiveTransition('funder')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#D4AF37] hover:bg-[#C09B28] text-[#1A1303] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Landmark className="w-3.5 h-3.5" /> For Funders
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSearchOpen((s) => !s)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#29384F] text-[#C3D1E3] hover:bg-[#162236] whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" /> Search
              </button>
              <button
                type="button"
                onClick={() => sceneApiRef.current?.resetCamera()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#29384F] text-[#C3D1E3] hover:bg-[#162236] whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
              <button
                type="button"
                onClick={onToggleReducedMotion}
                className={`px-2 py-1.5 text-[10.5px] font-mono rounded-md border whitespace-nowrap ${
                  reducedMotion
                    ? 'border-[#67E8F9] text-[#67E8F9]'
                    : 'border-[#29384F] text-[#8EA2BF] hover:text-white'
                }`}
              >
                {reducedMotion ? 'Motion: Off' : 'Motion: On'}
              </button>
              <button
                type="button"
                onClick={onSwitchTo2D}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[10.5px] font-mono rounded-md border border-[#29384F] text-[#8EA2BF] hover:text-white whitespace-nowrap"
                title="Switch to lightweight 2D canvas view"
              >
                <Grid className="w-3 h-3" /> 2D
              </button>
            </div>
          </div>

          {/* Row 2: Independent Network Layer Toggles */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1B2639]">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#6F84A3] mr-1">Layers</span>
            {layerButtons.map((b) => {
              const active = layers[b.key];
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onToggleLayer(b.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#17243A] border-[#3B5275] text-[#F1F5F9]'
                      : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1] hover:border-[#2E405C]'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.color, opacity: active ? 1 : 0.35 }}
                  />
                  <span>{b.label}</span>
                  <span className="font-mono text-[9.5px] opacity-65 tabular-nums">{b.count.toLocaleString('en-US')}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
