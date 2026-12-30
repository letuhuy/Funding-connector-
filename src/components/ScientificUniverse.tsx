import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AsehDataset,
  FunderProfile,
  MatchWeights,
  ScientistProfile,
  SelectedEntity,
  UserPerspective,
} from '../types/commons';
import {
  buildPublicationObservedEdges,
  type ObservedLinkBase,
  type UniverseLayout,
  type UniverseNodeKind,
  type UniverseNodeRecord,
  type Vec3,
} from '../data/universeLayout';
import { projectDisciplineBasis, type DisciplineId } from '../data/disciplines';
import {
  createFunderStarburstGeometry,
  createInstitutionCubeGeometry,
  createOpportunityRingGeometry,
  createProjectSphereGeometry,
  createScientistBustLodGeometry,
  createScientistHumanGeometry,
} from '../three/entityGeometries';
import {
  matchFunderToProject,
  matchScientistToOpportunity,
} from '../data/matchingEngine';
import type { NlSearchResult } from '../data/nlSearchEngine';
import { EntityShapeGlyph } from './EntityShapeGlyph';

export interface UniverseLayers {
  funders: boolean;
  projects: boolean;
  scientists: boolean;
  institutions: boolean;
  opportunities: boolean;
  publications: boolean;
  questions: boolean;
  observedLinks: boolean;
  matchmakingLinks: boolean;
}

export interface SharedUniverseFocus {
  x: number;
  y: number;
  z: number;
  dist: number;
}

export interface MatchmakingEdge {
  targetId?: string;
  from: Vec3;
  to: Vec3;
  colorHex: string;
  label: string;
  score: number;
}

interface ScientificUniverseProps {
  dataset?: AsehDataset;
  layout: UniverseLayout;
  questionNodes: UniverseNodeRecord[];
  publicationNodes: UniverseNodeRecord[];
  matchmakingEdges: MatchmakingEdge[];
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  weights: MatchWeights;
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
  perspectiveCommand: { seq: number; perspective: UserPerspective } | null;
  onSelectEntity: (entity: SelectedEntity) => void;
  onLaunchPerspective: (perspective: UserPerspective) => void;
  onLodChange: (lod: 'overview' | 'intermediate' | 'close') => void;
  reducedMotion: boolean;
  isReturningFromNetwork?: boolean;
  onWebGLFallback?: () => void;
  multidisciplinaryMode?: boolean;
}

// Pre-allocated math helpers (zero GC inside render loop)
const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _dimSlate = new THREE.Color(0x162131);

let _cachedSoftwareGl: boolean | null = null;
let _cachedWebGlOk: boolean | null = null;

export function detectSoftwareWebGL(): boolean {
  if (_cachedSoftwareGl !== null) return _cachedSoftwareGl;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) {
      _cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    _cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return _cachedSoftwareGl;
  } catch {
    _cachedSoftwareGl = true;
    return true;
  }
}

export function isWebGLAvailable(): boolean {
  if (_cachedWebGlOk !== null) return _cachedWebGlOk;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ok = !!gl;
    if (gl && 'getExtension' in gl) {
      (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    }
    _cachedWebGlOk = ok;
    return ok;
  } catch {
    _cachedWebGlOk = false;
    return false;
  }
}

interface ProjectedLabel {
  id: string;
  text: string;
  sub?: string;
  color?: string;
  x: number;
  y: number;
  kind: 'cluster' | 'funder' | 'beacon';
  opacity: number;
}

export const ScientificUniverse: React.FC<ScientificUniverseProps> = ({
  layout,
  questionNodes,
  publicationNodes,
  matchmakingEdges,
  scientistProfile,
  funderProfile,
  weights,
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
  perspectiveCommand,
  onSelectEntity,
  onLaunchPerspective,
  onLodChange,
  reducedMotion,
  isReturningFromNetwork,
  onWebGLFallback,
  multidisciplinaryMode = false,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hoveredNode, setHoveredNode] = useState<{
    x: number;
    y: number;
    record: UniverseNodeRecord;
  } | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [transitionStage, setTransitionStage] = useState<string>('');

  // Quick lookup for node position by id so selected node ring follows selection seamlessly
  const nodeById = useMemo(() => {
    const m = new Map<string, UniverseNodeRecord>();
    for (const r of layout.funders) m.set(r.id, r);
    for (const r of layout.projects) m.set(r.id, r);
    for (const r of layout.scientists) m.set(r.id, r);
    for (const r of layout.institutions) m.set(r.id, r);
    for (const r of layout.opportunities) m.set(r.id, r);
    for (const r of questionNodes) m.set(r.id, r);
    for (const r of publicationNodes) m.set(r.id, r);
    return m;
  }, [layout, questionNodes, publicationNodes]);

  const sceneApiRef = useRef<{
    flyTo: (pos: Vec3) => void;
    resetCamera: () => void;
    triggerPerspectiveTransition: (p: UserPerspective) => void;
    requestRender: () => void;
    updateQuestions: (qs: UniverseNodeRecord[]) => void;
    updatePublications: (pubs: UniverseNodeRecord[]) => void;
    applyFilters: (disc: DisciplineId | null, hidden: Set<DisciplineId>, kind: UniverseNodeKind | null, nl: NlSearchResult | null, hideUnrelated: boolean) => void;
    updateMatchLines: (edges: MatchmakingEdge[]) => void;
    updateSelectionRing: (rec: UniverseNodeRecord | null) => void;
  } | null>(null);

  const onSelectRef = useRef(onSelectEntity);
  onSelectRef.current = onSelectEntity;
  const onLaunchRef = useRef(onLaunchPerspective);
  onLaunchRef.current = onLaunchPerspective;
  const onFocusRef = useRef(onFocusChange);
  onFocusRef.current = onFocusChange;
  const onLodRef = useRef(onLodChange);
  onLodRef.current = onLodChange;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const filterDiscRef = useRef(filterDiscipline);
  filterDiscRef.current = filterDiscipline;
  const hiddenDiscRef = useRef(hiddenDisciplines);
  hiddenDiscRef.current = hiddenDisciplines;
  const filterKindRef = useRef(filterKind);
  filterKindRef.current = filterKind;
  const nlRef = useRef(nlResult);
  nlRef.current = nlResult;
  const hideUnrelatedRef = useRef(searchHideUnrelated);
  hideUnrelatedRef.current = searchHideUnrelated;
  const multiModeRef = useRef(multidisciplinaryMode);
  multiModeRef.current = multidisciplinaryMode;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const sciProfileRef = useRef(scientistProfile);
  sciProfileRef.current = scientistProfile;
  const funProfileRef = useRef(funderProfile);
  funProfileRef.current = funderProfile;
  const weightsRef = useRef(weights);
  weightsRef.current = weights;
  const onWebGLFallbackRef = useRef(onWebGLFallback);
  onWebGLFallbackRef.current = onWebGLFallback;

  // Initialize WebGL scene ONCE per dataset layout
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060a13);
    scene.fog = new THREE.FogExp2(0x060a13, 0.0021);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 650);
    const startDist = Math.max(24, Math.min(240, initialFocus.dist || 158));
    camera.position.set(
      initialFocus.x,
      initialFocus.y + startDist * 0.39,
      initialFocus.z + startDist * 0.92
    );

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      console.warn('WebGLRenderer unavailable; falling back to 2D view:', err);
      onWebGLFallbackRef.current?.();
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xbcd4ff, 0x101828, 1.05);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
    keyLight.position.set(85, 120, 95);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x6fa8ff, 1.1);
    rimLight.position.set(-90, -35, -95);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 14;
    controls.maxDistance = 285;
    controls.enablePan = true;
    controls.target.set(initialFocus.x, initialFocus.y, initialFocus.z);
    controls.update();

    // Equatorial reference rings
    const gridGroup = new THREE.Group();
    const eqRingMat = new THREE.LineBasicMaterial({
      color: 0x3b4f70,
      transparent: true,
      opacity: 0.22,
    });
    for (const radius of [36, 62, 92]) {
      const segs = 128;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, -34, Math.sin(a) * radius));
      }
      gridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), eqRingMat));
    }
    scene.add(gridGroup);

    // Subtle discipline constellation rings
    const haloGroup = new THREE.Group();
    const haloMats = new Map<DisciplineId, THREE.MeshBasicMaterial>();
    layout.clusters.forEach((c) => {
      const rGeo = new THREE.RingGeometry(c.radius * 0.88, c.radius * 0.92, 48);
      const rMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(c.color),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: c.id === 'unclassified' ? 0.06 : 0.11,
        depthWrite: false,
      });
      haloMats.set(c.id, rMat);
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.position.set(c.center.x, c.center.y, c.center.z);
      ring.rotation.x = Math.PI / 2;
      haloGroup.add(ring);
    });
    scene.add(haloGroup);

    // Adaptive Cluster & Subcluster Orb Layers (prominent when zoomed out at high coverage, fade as user zooms in)
    const clusterOrbMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const clusterOrbGeo = new THREE.SphereGeometry(1, 20, 16);
    const activeClusters = layout.clusters.filter((c) => c.projectCount > 0);
    const clusterOrbMesh = new THREE.InstancedMesh(clusterOrbGeo, clusterOrbMat, Math.max(1, activeClusters.length));
    clusterOrbMesh.userData = { layerKind: 'clusterOrb', clusters: activeClusters };
    const clusterOrbBaseColors = activeClusters.map((c, i) => {
      const orbR = Math.max(4.5, Math.min(13, 3.2 + Math.log10(1 + c.projectCount) * 2.4));
      _tmpPos.set(c.center.x, c.center.y, c.center.z);
      _tmpQuat.identity();
      _tmpScale.setScalar(orbR);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      clusterOrbMesh.setMatrixAt(i, _tmpMat4);
      const col = new THREE.Color(c.color);
      clusterOrbMesh.setColorAt(i, col);
      return col;
    });
    clusterOrbMesh.instanceMatrix.needsUpdate = true;
    if (clusterOrbMesh.instanceColor) clusterOrbMesh.instanceColor.needsUpdate = true;
    clusterOrbMesh.visible = false;
    scene.add(clusterOrbMesh);

    const subclusterOrbMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const subclusterOrbGeo = new THREE.SphereGeometry(1, 14, 12);
    const subclusterOrbMesh = new THREE.InstancedMesh(
      subclusterOrbGeo,
      subclusterOrbMat,
      Math.max(1, layout.subclusters.length)
    );
    subclusterOrbMesh.userData = { layerKind: 'subclusterOrb', subclusters: layout.subclusters };
    const subclusterBaseColors = layout.subclusters.map((s, i) => {
      _tmpPos.set(s.pos.x, s.pos.y, s.pos.z);
      _tmpQuat.identity();
      _tmpScale.setScalar(s.radius);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      subclusterOrbMesh.setMatrixAt(i, _tmpMat4);
      const col = new THREE.Color(s.color);
      subclusterOrbMesh.setColorAt(i, col);
      return col;
    });
    subclusterOrbMesh.instanceMatrix.needsUpdate = true;
    if (subclusterOrbMesh.instanceColor) subclusterOrbMesh.instanceColor.needsUpdate = true;
    subclusterOrbMesh.visible = false;
    scene.add(subclusterOrbMesh);

    const pickables: THREE.Object3D[] = [];

    // Helper to build an InstancedMesh preserving initial transforms for zero-scale hide filtering
    const buildInstanced = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      records: UniverseNodeRecord[],
      kind: UniverseNodeKind,
      scaleMult = 1,
      yawStep = 0
    ) => {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, records.length));
      mesh.userData = { layerKind: kind, records };
      const baseColors = records.map((r, i) => {
        _tmpPos.set(r.pos.x, r.pos.y, r.pos.z);
        _tmpQuat.setFromEuler(new THREE.Euler(0, i * yawStep, 0));
        _tmpScale.setScalar(r.size * scaleMult);
        _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
        mesh.setMatrixAt(i, _tmpMat4);
        const c = new THREE.Color(r.classification.subShade);
        mesh.setColorAt(i, c);
        return c;
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      return { mesh, baseColors };
    };

    const funderMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.3,
      roughness: 0.2,
      emissive: 0x1a2538,
      emissiveIntensity: 0.44,
      flatShading: true,
      transparent: true,
      opacity: 1,
    });
    const { mesh: funderMesh, baseColors: funderBaseColors } = buildInstanced(
      createFunderStarburstGeometry(),
      funderMat,
      layout.funders,
      'funder',
      1,
      0.35
    );
    scene.add(funderMesh);
    pickables.push(funderMesh);

    // Lightweight single-draw-call celestial glow halos for funding agency stars (no post-processing bloom)
    const funderGlowCount = layout.funders.length;
    const funderGlowPositions = new Float32Array(funderGlowCount * 3);
    const funderGlowColors = new Float32Array(funderGlowCount * 3);
    const funderGlowSizes = new Float32Array(funderGlowCount);
    layout.funders.forEach((r, i) => {
      funderGlowPositions[i * 3] = r.pos.x;
      funderGlowPositions[i * 3 + 1] = r.pos.y;
      funderGlowPositions[i * 3 + 2] = r.pos.z;
      const c = funderBaseColors[i];
      funderGlowColors[i * 3] = c.r;
      funderGlowColors[i * 3 + 1] = c.g;
      funderGlowColors[i * 3 + 2] = c.b;
      funderGlowSizes[i] = r.size * 5.2;
    });
    const funderGlowGeo = new THREE.BufferGeometry();
    funderGlowGeo.setAttribute('position', new THREE.BufferAttribute(funderGlowPositions, 3));
    funderGlowGeo.setAttribute('aColor', new THREE.BufferAttribute(funderGlowColors, 3));
    funderGlowGeo.setAttribute('aSize', new THREE.BufferAttribute(funderGlowSizes, 1));
    funderGlowGeo.computeBoundingSphere();
    const computeGlowScale = (h: number) =>
      (h * renderer.getPixelRatio() * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const funderGlowMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0.36 },
        uScale: { value: computeGlowScale(height) },
      },
      vertexShader: `
        attribute float aSize;
        attribute vec3 aColor;
        uniform float uScale;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (uScale / max(-mvPosition.z, 1.0)), 0.0, 96.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float falloff = pow(max(1.0 - d, 0.0001), 2.6);
          gl_FragColor = vec4(vColor, falloff * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const funderGlowState = { opacity: 0.36 };
    const funderGlowPoints = new THREE.Points(funderGlowGeo, funderGlowMat);
    funderGlowPoints.frustumCulled = false;
    scene.add(funderGlowPoints);

    const projectMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.14,
      emissive: 0x080e1a,
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.94,
    });
    const { mesh: projectMesh, baseColors: projectBaseColors } = buildInstanced(
      createProjectSphereGeometry(),
      projectMat,
      layout.projects,
      'project'
    );
    scene.add(projectMesh);
    pickables.push(projectMesh);

    const sciMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.18,
      emissive: 0x080e1a,
      emissiveIntensity: 0.26,
      transparent: true,
      opacity: 0,
    });
    const { mesh: sciHighMesh, baseColors: sciBaseColors } = buildInstanced(
      createScientistHumanGeometry(),
      sciMat,
      layout.scientists,
      'scientist',
      1.18,
      0.7
    );
    const { mesh: sciLodMesh } = buildInstanced(
      createScientistBustLodGeometry(),
      sciMat,
      layout.scientists,
      'scientist',
      1.25,
      0.7
    );
    sciHighMesh.visible = false;
    sciLodMesh.visible = false;
    scene.add(sciHighMesh, sciLodMesh);
    pickables.push(sciHighMesh, sciLodMesh);

    const instMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.28,
      emissive: 0x09101d,
      emissiveIntensity: 0.22,
      flatShading: true,
      transparent: true,
      opacity: 0,
    });
    const { mesh: instMesh, baseColors: instBaseColors } = buildInstanced(
      createInstitutionCubeGeometry(),
      instMat,
      layout.institutions,
      'institution',
      1,
      0.25
    );
    instMesh.visible = false;
    scene.add(instMesh);
    pickables.push(instMesh);

    const oppMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.55,
      emissive: 0x1e293b,
      emissiveIntensity: 0.52,
      transparent: true,
      opacity: 0,
    });
    const { mesh: oppMesh, baseColors: oppBaseColors } = buildInstanced(
      createOpportunityRingGeometry(),
      oppMat,
      layout.opportunities,
      'opportunity',
      1.15,
      0.45
    );
    oppMesh.visible = false;
    scene.add(oppMesh);
    pickables.push(oppMesh);

    // Multidisciplinary colored arc segments
    const SEG_STEPS = 7;
    const totalMultiVerts = layout.multiSegments.length * SEG_STEPS * 2;
    const multiPositions = new Float32Array(totalMultiVerts * 3);
    const multiColors = new Float32Array(totalMultiVerts * 3);
    const multiBaseColArr: Array<{ color: THREE.Color; parentKind: UniverseNodeKind; disc: DisciplineId }> = [];
    let mCursor = 0;
    for (const seg of layout.multiSegments) {
      const col = new THREE.Color(seg.color);
      for (let s = 0; s < SEG_STEPS; s++) {
        const a0 = seg.startAngle + (s / SEG_STEPS) * seg.arcLength;
        const a1 = seg.startAngle + ((s + 1) / SEG_STEPS) * seg.arcLength;
        const o = mCursor * 3;
        multiPositions[o] = seg.pos.x + Math.cos(a0) * seg.radius;
        multiPositions[o + 1] = seg.pos.y + Math.sin(a0) * seg.radius * 0.35;
        multiPositions[o + 2] = seg.pos.z + Math.sin(a0) * seg.radius;
        multiPositions[o + 3] = seg.pos.x + Math.cos(a1) * seg.radius;
        multiPositions[o + 4] = seg.pos.y + Math.sin(a1) * seg.radius * 0.35;
        multiPositions[o + 5] = seg.pos.z + Math.sin(a1) * seg.radius;
        multiColors[o] = col.r; multiColors[o + 1] = col.g; multiColors[o + 2] = col.b;
        multiColors[o + 3] = col.r; multiColors[o + 4] = col.g; multiColors[o + 5] = col.b;
        mCursor += 2;
      }
      multiBaseColArr.push({ color: col, parentKind: seg.parentKind, disc: seg.disciplineId });
    }
    const multiGeo = new THREE.BufferGeometry();
    multiGeo.setAttribute('position', new THREE.BufferAttribute(multiPositions, 3));
    const multiColorAttr = new THREE.BufferAttribute(multiColors, 3);
    multiGeo.setAttribute('color', multiColorAttr);
    const multiArcLines = new THREE.LineSegments(
      multiGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false })
    );
    scene.add(multiArcLines);

    // Multidisciplinary bridge lines (solid = source-reported, dashed = provisional AI-inferred)
    const solidBridges = layout.multiBridgeLines.filter((b) => b.provenance === 'source-reported');
    const provBridges = layout.multiBridgeLines.filter((b) => b.provenance === 'provisional');
    const buildBridgeSet = (bridges: typeof layout.multiBridgeLines, dashed: boolean) => {
      const positions = new Float32Array(bridges.length * 6);
      const basePositions = new Float32Array(bridges.length * 6);
      const colors = new Float32Array(bridges.length * 6);
      const tmp = new THREE.Color();
      bridges.forEach((b, i) => {
        const o = i * 6;
        basePositions[o] = b.from.x; basePositions[o + 1] = b.from.y; basePositions[o + 2] = b.from.z;
        basePositions[o + 3] = b.to.x; basePositions[o + 4] = b.to.y; basePositions[o + 5] = b.to.z;
        positions[o] = b.from.x; positions[o + 1] = b.from.y; positions[o + 2] = b.from.z;
        positions[o + 3] = b.to.x; positions[o + 4] = b.to.y; positions[o + 5] = b.to.z;
        tmp.set(b.color);
        colors[o] = tmp.r; colors[o + 1] = tmp.g; colors[o + 2] = tmp.b;
        colors[o + 3] = tmp.r; colors[o + 4] = tmp.g; colors[o + 5] = tmp.b;
      });
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = dashed
        ? new THREE.LineDashedMaterial({ vertexColors: true, dashSize: 2.0, gapSize: 1.6, transparent: true, opacity: 0.22, depthWrite: false })
        : new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.28, depthWrite: false });
      const lines = new THREE.LineSegments(geo, mat);
      if (dashed && bridges.length > 0) lines.computeLineDistances();
      lines.visible = false;
      return { lines, posAttr, basePositions, bridges };
    };
    const solidBridgeSet = buildBridgeSet(solidBridges, false);
    const provBridgeSet = buildBridgeSet(provBridges, true);
    scene.add(solidBridgeSet.lines, provBridgeSet.lines);

    // Selection halo ring (persists across 2D <-> 3D transitions!)
    const selRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.14, 12, 36),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    selRingMesh.rotation.x = Math.PI / 2;
    selRingMesh.visible = false;
    scene.add(selRingMesh);

    const questionGroup = new THREE.Group();
    const pubGroup = new THREE.Group();
    scene.add(questionGroup, pubGroup);

    // Matchmaking Anchor Beacons
    const matchAnchorGroup = new THREE.Group();
    const sciAnchorMesh = new THREE.Mesh(
      createScientistHumanGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.95, roughness: 0.2 })
    );
    sciAnchorMesh.scale.setScalar(2.4);
    sciAnchorMesh.position.set(0, 26, 0);
    const funAnchorMesh = new THREE.Mesh(
      createFunderStarburstGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xf5c84c, emissive: 0x9a6d0e, emissiveIntensity: 0.95, flatShading: true, metalness: 0.42, roughness: 0.2 })
    );
    funAnchorMesh.scale.setScalar(2.5);
    funAnchorMesh.position.set(0, -22, 0);
    matchAnchorGroup.add(sciAnchorMesh, funAnchorMesh);
    matchAnchorGroup.visible = false;
    scene.add(matchAnchorGroup);

    // Perspective transition beacon
    const beaconGroup = new THREE.Group();
    const beaconCore = new THREE.Mesh(
      createScientistHumanGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x10b981, emissiveIntensity: 1.1, roughness: 0.2 })
    );
    beaconCore.scale.setScalar(2.6);
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.4, 0.16, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0x86efac, transparent: true, opacity: 0.85 })
    );
    beaconGroup.add(beaconCore, beaconRing);
    beaconGroup.visible = false;
    scene.add(beaconGroup);

    // Observed relationship lines (solid, colored by connected project discipline, with clean endpoint filtering)
    interface ObservedLineSet {
      lines: THREE.LineSegments;
      posAttr: THREE.BufferAttribute;
      colAttr: THREE.BufferAttribute;
      basePositions: Float32Array;
      baseColors: Float32Array;
      meta: Array<{
        disciplineId: DisciplineId;
        endpointIds: [string, string];
        priority: boolean;
      }>;
    }

    const buildLineSegments = (
      pairs: Array<ObservedLinkBase & { strength?: number }>,
      opacity: number
    ): ObservedLineSet => {
      const positions = new Float32Array(pairs.length * 6);
      const basePositions = new Float32Array(pairs.length * 6);
      const colors = new Float32Array(pairs.length * 6);
      const baseColors = new Float32Array(pairs.length * 6);
      const meta: ObservedLineSet['meta'] = [];
      const tmpC = new THREE.Color();
      pairs.forEach((p, i) => {
        const o = i * 6;
        basePositions[o] = p.from.x; basePositions[o + 1] = p.from.y; basePositions[o + 2] = p.from.z;
        basePositions[o + 3] = p.to.x; basePositions[o + 4] = p.to.y; basePositions[o + 5] = p.to.z;
        positions[o] = p.from.x; positions[o + 1] = p.from.y; positions[o + 2] = p.from.z;
        positions[o + 3] = p.to.x; positions[o + 4] = p.to.y; positions[o + 5] = p.to.z;
        tmpC.set(p.color);
        const mult = p.strength ? 0.65 + p.strength * 0.42 : 0.92;
        const r0 = Math.min(1, tmpC.r * mult);
        const g0 = Math.min(1, tmpC.g * mult);
        const b0 = Math.min(1, tmpC.b * mult);
        const r1 = Math.min(1, tmpC.r * 0.78);
        const g1 = Math.min(1, tmpC.g * 0.78);
        const b1 = Math.min(1, tmpC.b * 0.78);
        baseColors[o] = r0; baseColors[o + 1] = g0; baseColors[o + 2] = b0;
        baseColors[o + 3] = r1; baseColors[o + 4] = g1; baseColors[o + 5] = b1;
        colors[o] = r0; colors[o + 1] = g0; colors[o + 2] = b0;
        colors[o + 3] = r1; colors[o + 4] = g1; colors[o + 5] = b1;
        meta.push({
          disciplineId: p.disciplineId,
          endpointIds: p.endpointIds,
          priority: !!p.priority,
        });
      });
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      const colAttr = new THREE.BufferAttribute(colors, 3);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('color', colAttr);
      const lines = new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false })
      );
      return { lines, posAttr, colAttr, basePositions, baseColors, meta };
    };

    const fundingSet = buildLineSegments(layout.edges.funding, 0.24);
    const scientistSet = buildLineSegments(layout.edges.scientist, 0);
    scientistSet.lines.visible = false;
    const institutionSet = buildLineSegments(layout.edges.institution, 0);
    institutionSet.lines.visible = false;
    const opportunitySet = buildLineSegments(layout.edges.opportunity, 0);
    opportunitySet.lines.visible = false;
    let pubLineSet: ObservedLineSet | null = null;
    const fundingLines = fundingSet.lines;
    const scientistLines = scientistSet.lines;
    const institutionLines = institutionSet.lines;
    const opportunityLines = opportunitySet.lines;
    scene.add(fundingLines, scientistLines, institutionLines, opportunityLines);

    const rebuildPubLines = (pubs: UniverseNodeRecord[]) => {
      if (pubLineSet) {
        scene.remove(pubLineSet.lines);
        pubLineSet.lines.geometry.dispose();
        (pubLineSet.lines.material as THREE.Material).dispose();
        pubLineSet = null;
      }
      const pEdges = buildPublicationObservedEdges(pubs, layout);
      if (pEdges.length > 0) {
        pubLineSet = buildLineSegments(pEdges, 0.3);
        scene.add(pubLineSet.lines);
      }
    };

    // Potential matchmaking dashed lines
    const matchGeo = new THREE.BufferGeometry();
    const matchLines = new THREE.LineSegments(
      matchGeo,
      new THREE.LineDashedMaterial({
        vertexColors: true,
        dashSize: 2.4,
        gapSize: 1.4,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    matchLines.visible = false;
    scene.add(matchLines);

    if (!isSoftwareGl) renderer.compile(scene, camera);

    const rebuildGroup = (group: THREE.Group, records: UniverseNodeRecord[], isPub: boolean) => {
      while (group.children.length > 0) {
        const c = group.children.pop() as THREE.Mesh;
        c.geometry?.dispose();
        if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
      }
      records.forEach((rec) => {
        const geo = isPub ? new THREE.SphereGeometry(rec.size, 12, 12) : new THREE.IcosahedronGeometry(rec.size, 0);
        const col = new THREE.Color(rec.classification.primaryColor);
        const mat = isPub
          ? new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x64748b, emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.35 })
          : new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45, wireframe: true });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(rec.pos.x, rec.pos.y, rec.pos.z);
        mesh.userData = { directRecord: rec };
        group.add(mesh);
      });
    };

    const applyFilters = (
      disc: DisciplineId | null,
      hidden: Set<DisciplineId>,
      kind: UniverseNodeKind | null,
      nl: NlSearchResult | null,
      hideUnrelated: boolean
    ) => {
      const ctxTint = new THREE.Color(0x3a4d68);
      const isHidden = (rec: UniverseNodeRecord) => {
        if (hidden.has(rec.classification.primaryId)) return true;
        if (nl && hideUnrelated && !nl.directMatchIds.has(rec.id) && !nl.contextualIds.has(rec.id)) return true;
        return false;
      };
      const isDirect = (rec: UniverseNodeRecord) => !nl || nl.directMatchIds.has(rec.id);
      const isContextual = (rec: UniverseNodeRecord) => !!nl && !nl.directMatchIds.has(rec.id) && nl.contextualIds.has(rec.id);
      const isHighlighted = (rec: UniverseNodeRecord) => {
        const kindOk = !kind || rec.kind === kind;
        const discOk = !disc || rec.classification.primaryId === disc || rec.classification.mix.some((m) => m.id === disc && m.weight >= 0.16);
        return kindOk && discOk && isDirect(rec);
      };

      const paintAndHide = (
        mesh: THREE.InstancedMesh,
        records: UniverseNodeRecord[],
        baseColors: THREE.Color[],
        scaleMult: number,
        yawStep: number
      ) => {
        records.forEach((r, i) => {
          const hide = isHidden(r);
          const directHi = !hide && isHighlighted(r);
          const ctxHi = !hide && isContextual(r);
          const boost = nl && directHi ? 1.24 : 1;
          _tmpPos.set(r.pos.x, r.pos.y, r.pos.z);
          _tmpQuat.setFromEuler(new THREE.Euler(0, i * yawStep, 0));
          _tmpScale.setScalar(hide ? 0 : r.size * scaleMult * boost);
          _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
          mesh.setMatrixAt(i, _tmpMat4);
          mesh.setColorAt(i, directHi ? baseColors[i] : ctxHi ? ctxTint : _dimSlate);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };

      paintAndHide(funderMesh, layout.funders, funderBaseColors, 1, 0.35);
      const glowSizeAttr = funderGlowGeo.getAttribute('aSize') as THREE.BufferAttribute;
      const glowSizeArr = glowSizeAttr.array as Float32Array;
      layout.funders.forEach((r, i) => {
        const active = !isHidden(r) && isHighlighted(r);
        const boost = nl && active ? 1.24 : 1;
        glowSizeArr[i] = active ? r.size * 5.2 * boost : 0;
      });
      glowSizeAttr.needsUpdate = true;
      paintAndHide(projectMesh, layout.projects, projectBaseColors, 1, 0);
      paintAndHide(instMesh, layout.institutions, instBaseColors, 1, 0.25);
      paintAndHide(oppMesh, layout.opportunities, oppBaseColors, 1.15, 0.45);
      paintAndHide(sciHighMesh, layout.scientists, sciBaseColors, 1.18, 0.7);
      paintAndHide(sciLodMesh, layout.scientists, sciBaseColors, 1.25, 0.7);

      haloMats.forEach((mat, id) => {
        if (hidden.has(id)) mat.opacity = 0;
        else if (nl) mat.opacity = 0.04;
        else if (!disc) mat.opacity = id === 'unclassified' ? 0.06 : 0.11;
        else mat.opacity = id === disc ? 0.34 : 0.025;
      });

      activeClusters.forEach((c, i) => {
        const show = !hidden.has(c.id) && (!disc || disc === c.id) && !nl;
        clusterOrbMesh.setColorAt(i, show ? clusterOrbBaseColors[i] : _dimSlate);
      });
      if (clusterOrbMesh.instanceColor) clusterOrbMesh.instanceColor.needsUpdate = true;

      layout.subclusters.forEach((s, i) => {
        const show = !hidden.has(s.clusterId) && (!disc || disc === s.clusterId) && !nl;
        subclusterOrbMesh.setColorAt(i, show ? subclusterBaseColors[i] : _dimSlate);
      });
      if (subclusterOrbMesh.instanceColor) subclusterOrbMesh.instanceColor.needsUpdate = true;

      const filterNodeMap = new Map<string, UniverseNodeRecord>();
      for (const r of layout.funders) filterNodeMap.set(r.id, r);
      for (const r of layout.projects) filterNodeMap.set(r.id, r);
      for (const r of layout.scientists) filterNodeMap.set(r.id, r);
      for (const r of layout.institutions) filterNodeMap.set(r.id, r);
      for (const r of layout.opportunities) filterNodeMap.set(r.id, r);

      const filterObservedLineSet = (set: ObservedLineSet | null) => {
        if (!set || set.meta.length === 0) return;
        const posArr = set.posAttr.array as Float32Array;
        const colArr = set.colAttr.array as Float32Array;
        const hasFilter = !!disc || !!kind || !!nl;
        for (let i = 0; i < set.meta.length; i++) {
          const m = set.meta[i];
          const o = i * 6;
          const n0 = filterNodeMap.get(m.endpointIds[0]);
          const n1 = filterNodeMap.get(m.endpointIds[1]);
          const endHidden = (n0 ? isHidden(n0) : false) || (n1 ? isHidden(n1) : false);
          if (hidden.has(m.disciplineId) || endHidden) {
            // Collapse segment to zero length so NO dangling line can ever appear
            posArr[o] = 0; posArr[o + 1] = 0; posArr[o + 2] = 0;
            posArr[o + 3] = 0; posArr[o + 4] = 0; posArr[o + 5] = 0;
            continue;
          }
          posArr[o] = set.basePositions[o]; posArr[o + 1] = set.basePositions[o + 1]; posArr[o + 2] = set.basePositions[o + 2];
          posArr[o + 3] = set.basePositions[o + 3]; posArr[o + 4] = set.basePositions[o + 4]; posArr[o + 5] = set.basePositions[o + 5];

          const discOk = !disc || m.disciplineId === disc;
          const kindOk = !kind || n0?.kind === kind || n1?.kind === kind;
          const nlOk = !nl || nl.directMatchIds.has(m.endpointIds[0]) || nl.directMatchIds.has(m.endpointIds[1]);
          const active = !hasFilter || m.priority || (discOk && kindOk && nlOk);

          if (active) {
            colArr[o] = set.baseColors[o]; colArr[o + 1] = set.baseColors[o + 1]; colArr[o + 2] = set.baseColors[o + 2];
            colArr[o + 3] = set.baseColors[o + 3]; colArr[o + 4] = set.baseColors[o + 4]; colArr[o + 5] = set.baseColors[o + 5];
          } else {
            colArr[o] = _dimSlate.r; colArr[o + 1] = _dimSlate.g; colArr[o + 2] = _dimSlate.b;
            colArr[o + 3] = _dimSlate.r; colArr[o + 4] = _dimSlate.g; colArr[o + 5] = _dimSlate.b;
          }
        }
        set.posAttr.needsUpdate = true;
        set.colAttr.needsUpdate = true;
      };

      filterObservedLineSet(fundingSet);
      filterObservedLineSet(scientistSet);
      filterObservedLineSet(institutionSet);
      filterObservedLineSet(opportunitySet);
      filterObservedLineSet(pubLineSet);

      const filterBridgeSet = (set: typeof solidBridgeSet) => {
        if (!set.bridges.length) return;
        const posArr = set.posAttr.array as Float32Array;
        for (let i = 0; i < set.bridges.length; i++) {
          const b = set.bridges[i];
          const o = i * 6;
          if (hidden.has(b.primaryDisciplineId) || hidden.has(b.secondaryDisciplineId)) {
            posArr[o] = 0; posArr[o + 1] = 0; posArr[o + 2] = 0;
            posArr[o + 3] = 0; posArr[o + 4] = 0; posArr[o + 5] = 0;
          } else {
            posArr[o] = set.basePositions[o]; posArr[o + 1] = set.basePositions[o + 1]; posArr[o + 2] = set.basePositions[o + 2];
            posArr[o + 3] = set.basePositions[o + 3]; posArr[o + 4] = set.basePositions[o + 4]; posArr[o + 5] = set.basePositions[o + 5];
          }
        }
        set.posAttr.needsUpdate = true;
      };
      filterBridgeSet(solidBridgeSet);
      filterBridgeSet(provBridgeSet);

      let vc = 0;
      for (const seg of multiBaseColArr) {
        const show = !hidden.has(seg.disc) && (!disc || seg.disc === disc) && (!kind || seg.parentKind === kind) && !nl;
        const col = show ? seg.color : _dimSlate;
        for (let s = 0; s < SEG_STEPS * 2; s++) {
          multiColorAttr.setXYZ(vc++, col.r, col.g, col.b);
        }
      }
      multiColorAttr.needsUpdate = true;
    };

    const updateMatchLines = (edges: MatchmakingEdge[]) => {
      const positions = new Float32Array(edges.length * 6);
      const colors = new Float32Array(edges.length * 6);
      const tmp = new THREE.Color();
      edges.forEach((e, i) => {
        const o = i * 6;
        positions[o] = e.from.x; positions[o + 1] = e.from.y; positions[o + 2] = e.from.z;
        positions[o + 3] = e.to.x; positions[o + 4] = e.to.y; positions[o + 5] = e.to.z;
        tmp.set(e.colorHex);
        colors[o] = tmp.r; colors[o + 1] = tmp.g; colors[o + 2] = tmp.b;
        colors[o + 3] = tmp.r; colors[o + 4] = tmp.g; colors[o + 5] = tmp.b;
      });
      matchGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      matchGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      matchLines.computeLineDistances();
      matchLines.visible = edges.length > 0 && layersRef.current.matchmakingLinks;
      matchAnchorGroup.visible = matchLines.visible;
    };

    const updateSelectionRing = (rec: UniverseNodeRecord | null) => {
      if (!rec) {
        selRingMesh.visible = false;
        return;
      }
      selRingMesh.position.set(rec.pos.x, rec.pos.y, rec.pos.z);
      selRingMesh.scale.setScalar(Math.max(0.7, rec.size * 1.15));
      selRingMesh.visible = true;
    };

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
      if (!gl || !gl.fenceSync) { frameId = window.setTimeout(cb, 80); return; }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) { if (sync) gl.deleteSync(sync); return; }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) frameId = window.setTimeout(poll, 5);
        else { if (sync) gl.deleteSync(sync); frameId = window.setTimeout(cb, 80); }
      };
      frameId = window.setTimeout(poll, 5);
    };

    let lastLabelUpdate = 0;
    const updateProjectedLabels = (currentDist: number) => {
      const now = performance.now();
      if (now - lastLabelUpdate < 65) return;
      lastLabelUpdate = now;

      onLodRef.current(currentDist > 125 ? 'overview' : currentDist > 72 ? 'intermediate' : 'close');
      onFocusRef.current({
        x: controls.target.x,
        y: controls.target.y,
        z: controls.target.z,
        dist: currentDist,
      });

      const w = container.clientWidth;
      const h = container.clientHeight;
      const out: ProjectedLabel[] = [];

      if (currentDist > 58) {
        for (const c of layout.clusters) {
          if (hiddenDiscRef.current.has(c.id)) continue;
          if (filterDiscRef.current && filterDiscRef.current !== c.id) continue;
          _projVec.set(c.center.x, c.center.y + 11, c.center.z).project(camera);
          if (_projVec.z < 1 && Math.abs(_projVec.x) < 1.04 && Math.abs(_projVec.y) < 1.04) {
            out.push({
              id: `cl:${c.id}`,
              text: c.shortLabel,
              sub: `${c.projectCount.toLocaleString('en-US')} projects`,
              color: c.color,
              x: ((_projVec.x + 1) / 2) * w,
              y: ((-_projVec.y + 1) / 2) * h,
              kind: 'cluster',
              opacity: Math.min(1, (currentDist - 52) / 50) * 0.92,
            });
          }
        }
      }

      // Adaptive subcluster labels when zooming into high-coverage universe
      if (layout.displayStats.clusteredMode && currentDist >= 62 && currentDist <= 135 && !nlRef.current) {
        let shownSub = 0;
        for (let i = 0; i < layout.subclusters.length && shownSub < 10; i++) {
          const s = layout.subclusters[i];
          if (hiddenDiscRef.current.has(s.clusterId)) continue;
          if (filterDiscRef.current && filterDiscRef.current !== s.clusterId) continue;
          _projVec.set(s.pos.x, s.pos.y + s.radius + 1.2, s.pos.z).project(camera);
          if (_projVec.z < 1 && Math.abs(_projVec.x) < 0.88 && Math.abs(_projVec.y) < 0.88) {
            shownSub++;
            out.push({
              id: s.id,
              text: `${s.label} · ${s.projectCount.toLocaleString('en-US')}`,
              color: s.color,
              x: ((_projVec.x + 1) / 2) * w,
              y: ((-_projVec.y + 1) / 2) * h,
              kind: 'funder',
              opacity: Math.min(0.76, (140 - currentDist) / 48),
            });
          }
        }
      }

      if (layersRef.current.funders && currentDist < 145) {
        const limit = currentDist < 58 ? 16 : 8;
        let shown = 0;
        for (let i = 0; i < layout.funders.length && shown < limit; i++) {
          const f = layout.funders[i];
          if (hiddenDiscRef.current.has(f.classification.primaryId)) continue;
          if (filterDiscRef.current && f.classification.primaryId !== filterDiscRef.current) continue;
          _projVec.set(f.pos.x, f.pos.y + f.size + 1.8, f.pos.z).project(camera);
          if (_projVec.z < 1 && Math.abs(_projVec.x) < 0.95 && Math.abs(_projVec.y) < 0.95) {
            shown++;
            out.push({
              id: `fl:${f.id}`,
              text: f.label.length > 26 ? `${f.label.slice(0, 25)}…` : f.label,
              color: f.classification.primaryColor,
              x: ((_projVec.x + 1) / 2) * w,
              y: ((-_projVec.y + 1) / 2) * h,
              kind: 'funder',
              opacity: Math.min(0.92, (150 - currentDist) / 55),
            });
          }
        }
      }

      if (beaconGroup.visible) {
        _projVec.copy(beaconGroup.position);
        _projVec.y += 5.5;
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
      const currentDist = camera.position.distanceTo(controls.target);

      const dampOp = (mat: { opacity: number }, target: number, visibleObj: THREE.Object3D) => {
        const next = reducedMotionRef.current ? target : THREE.MathUtils.damp(mat.opacity, target, 6.5, dt);
        if (Math.abs(next - target) > 0.01) { mat.opacity = next; keepAnimating = true; }
        else mat.opacity = target;
        visibleObj.visible = mat.opacity > 0.015;
      };

      const l = layersRef.current;
      const isClustered = layout.displayStats.clusteredMode && !nlRef.current;
      // Smooth LOD crossfade: zoomed out (> 118) emphasizes cluster/subcluster orbs; zooming in (< 66) expands individual projects
      const orbFactor = isClustered ? THREE.MathUtils.clamp((currentDist - 66) / 62, 0, 1) : 0;
      const projectLodOpacity = l.projects ? (isClustered ? THREE.MathUtils.lerp(0.94, 0.42, orbFactor) : 0.94) : 0;

      dampOp(funderMat, l.funders ? 1 : 0, funderMesh);
      dampOp(funderGlowState, l.funders ? (nlRef.current ? 0.28 : 0.36) : 0, funderGlowPoints);
      funderGlowMat.uniforms.uOpacity.value = funderGlowState.opacity;
      dampOp(projectMat, projectLodOpacity, projectMesh);
      dampOp(clusterOrbMat, l.projects && isClustered ? orbFactor * 0.15 : 0, clusterOrbMesh);
      dampOp(subclusterOrbMat, l.projects && isClustered ? orbFactor * 0.22 : 0, subclusterOrbMesh);

      const sciTarget = l.scientists ? 0.96 : 0;
      const sciNext = reducedMotionRef.current ? sciTarget : THREE.MathUtils.damp(sciMat.opacity, sciTarget, 6.5, dt);
      if (Math.abs(sciNext - sciTarget) > 0.01) { sciMat.opacity = sciNext; keepAnimating = true; }
      else sciMat.opacity = sciTarget;
      const sciVis = sciMat.opacity > 0.015;
      const useHighHuman = currentDist < 102;
      sciHighMesh.visible = sciVis && useHighHuman;
      sciLodMesh.visible = sciVis && !useHighHuman;

      dampOp(instMat, l.institutions ? 0.94 : 0, instMesh);
      dampOp(oppMat, l.opportunities ? 0.96 : 0, oppMesh);

      const edgeLodOpacity = isClustered ? THREE.MathUtils.lerp(0.24, 0.1, orbFactor) : 0.24;
      const obsOn = l.observedLinks;
      dampOp(fundingLines.material as THREE.LineBasicMaterial, obsOn && l.funders && l.projects ? edgeLodOpacity : 0, fundingLines);
      dampOp(scientistLines.material as THREE.LineBasicMaterial, obsOn && l.scientists ? 0.24 : 0, scientistLines);
      dampOp(institutionLines.material as THREE.LineBasicMaterial, obsOn && l.institutions ? 0.2 : 0, institutionLines);
      dampOp(opportunityLines.material as THREE.LineBasicMaterial, obsOn && l.opportunities && l.funders ? 0.28 : 0, opportunityLines);
      if (pubLineSet) {
        dampOp(pubLineSet.lines.material as THREE.LineBasicMaterial, obsOn && l.publications ? 0.34 : 0, pubLineSet.lines);
      }

      const showMulti = multiModeRef.current;
      solidBridgeSet.lines.visible = showMulti && solidBridgeSet.bridges.length > 0;
      provBridgeSet.lines.visible = showMulti && provBridgeSet.bridges.length > 0;
      multiArcLines.visible = (l.funders || l.projects || l.institutions || l.scientists) && (showMulti || l.funders);
      matchLines.visible = l.matchmakingLinks && (matchGeo.getAttribute('position')?.count || 0) > 0;
      matchAnchorGroup.visible = matchLines.visible;
      questionGroup.visible = l.questions;
      pubGroup.visible = l.publications;

      if (targetCamPos && targetLookAt) {
        const lambda = reducedMotionRef.current ? 40 : 3.6;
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

      if (activePerspectiveAnim) {
        transitionTimer += dt;
        beaconRing.rotation.z += dt * 1.4;
        beaconRing.rotation.x = Math.PI * 0.35 + Math.sin(transitionTimer * 2) * 0.25;
        keepAnimating = true;
        if (transitionTimer > 0.7 && transitionTimer < 1.6) {
          setTransitionStage(
            activePerspectiveAnim === 'scientist'
              ? 'Navigating toward your matched funding community…'
              : 'Converging on mission-aligned research portfolios…'
          );
        }
        if (transitionTimer >= 2.05) {
          const targetP = activePerspectiveAnim;
          activePerspectiveAnim = null;
          setTransitionStage('');
          onLaunchRef.current(targetP);
        }
      }

      controls.update();
      renderer.render(scene, camera);
      updateProjectedLabels(currentDist);
      return keepAnimating;
    };

    let lastTime = performance.now();
    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) { renderDirty = true; return; }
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

    controls.addEventListener('start', () => {
      targetCamPos = null;
      targetLookAt = null;
    });
    controls.addEventListener('change', requestRender);

    if (isReturningFromNetwork && !reducedMotionRef.current) {
      targetCamPos = new THREE.Vector3(0, 62, 158);
      targetLookAt = new THREE.Vector3(0, 0, 0);
    }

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
      if (first.object.userData?.directRecord) return first.object.userData.directRecord as UniverseNodeRecord;
      const records = first.object.userData?.records as UniverseNodeRecord[] | undefined;
      if (records && typeof first.instanceId === 'number' && records[first.instanceId]) {
        const rec = records[first.instanceId];
        if (hiddenDiscRef.current.has(rec.classification.primaryId)) return null;
        return rec;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => { downX = e.clientX; downY = e.clientY; };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rec = getHitRecord(e);
      if (rec) {
        onSelectRef.current(rec.entity);
        targetLookAt = new THREE.Vector3(rec.pos.x, rec.pos.y, rec.pos.z);
        const dir = camera.position.clone().sub(controls.target).normalize();
        const dist = Math.min(54, Math.max(22, camera.position.distanceTo(controls.target) * 0.52));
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
      funderGlowMat.uniforms.uScale.value = computeGlowScale(h);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    sceneApiRef.current = {
      flyTo: (pos: Vec3) => {
        targetLookAt = new THREE.Vector3(pos.x, pos.y, pos.z);
        targetCamPos = new THREE.Vector3(pos.x + 16, pos.y + 11, pos.z + 24);
        requestRender();
      },
      resetCamera: () => {
        targetCamPos = new THREE.Vector3(0, 62, 158);
        targetLookAt = new THREE.Vector3(0, 0, 0);
        beaconGroup.visible = false;
        applyFilters(filterDiscRef.current, hiddenDiscRef.current, filterKindRef.current, nlRef.current, hideUnrelatedRef.current);
        requestRender();
      },
      requestRender,
      applyFilters: (disc, hidden, kind, nl, hideUnrelated) => {
        applyFilters(disc, hidden, kind, nl, hideUnrelated);
        requestRender();
      },
      updateMatchLines: (edges) => {
        updateMatchLines(edges);
        requestRender();
      },
      updateQuestions: (qs) => {
        rebuildGroup(questionGroup, qs, false);
        requestRender();
      },
      updatePublications: (pubs) => {
        rebuildGroup(pubGroup, pubs, true);
        rebuildPubLines(pubs);
        applyFilters(filterDiscRef.current, hiddenDiscRef.current, filterKindRef.current, nlRef.current, hideUnrelatedRef.current);
        requestRender();
      },
      updateSelectionRing: (rec) => {
        updateSelectionRing(rec);
        requestRender();
      },
      triggerPerspectiveTransition: (p: UserPerspective) => {
        if (reducedMotionRef.current) { onLaunchRef.current(p); return; }
        setTransitionStage(
          p === 'scientist'
            ? 'Highlighting open opportunities aligned with your profile…'
            : 'Highlighting research projects aligned with your mission…'
        );
        const cx = { x: 0, y: 0, z: 0 };
        let count = 0;
        const hiGreen = new THREE.Color(0x22c55e);

        if (p === 'scientist') {
          oppMesh.visible = true;
          oppMat.opacity = 1;
          layout.opportunities.forEach((op, i) => {
            if (op.entity.kind !== 'opportunity') return;
            const m = matchScientistToOpportunity(sciProfileRef.current, op.entity.item, weightsRef.current);
            if ((m.score ?? 0) >= 52) {
              oppMesh.setColorAt(i, hiGreen);
              cx.x += op.pos.x; cx.y += op.pos.y; cx.z += op.pos.z;
              count++;
            } else oppMesh.setColorAt(i, _dimSlate);
          });
          if (oppMesh.instanceColor) oppMesh.instanceColor.needsUpdate = true;
          layout.projects.forEach((_proj, i) => projectMesh.setColorAt(i, _dimSlate));
          if (projectMesh.instanceColor) projectMesh.instanceColor.needsUpdate = true;
          (beaconCore.material as THREE.MeshStandardMaterial).emissive.setHex(0x10b981);
        } else {
          layout.projects.forEach((proj, i) => {
            if (proj.entity.kind !== 'project') return;
            const m = matchFunderToProject(funProfileRef.current, proj.entity.item, weightsRef.current);
            if ((m.score ?? 0) >= 52) {
              projectMesh.setColorAt(i, hiGreen);
              cx.x += proj.pos.x; cx.y += proj.pos.y; cx.z += proj.pos.z;
              count++;
            } else projectMesh.setColorAt(i, _dimSlate);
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

    // Hydrate initial shared state cleanly
    rebuildGroup(questionGroup, questionNodes, false);
    rebuildGroup(pubGroup, publicationNodes, true);
    rebuildPubLines(publicationNodes);
    applyFilters(filterDiscRef.current, hiddenDiscRef.current, filterKindRef.current, nlRef.current, hideUnrelatedRef.current);
    updateMatchLines(matchmakingEdges);
    if (selectedEntityId) updateSelectionRing(nodeById.get(selectedEntityId) || null);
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
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [layout, isReturningFromNetwork]);

  // Sync shared React state without resetting camera or losing selection
  useEffect(() => { sceneApiRef.current?.requestRender(); }, [layers, multidisciplinaryMode]);
  useEffect(() => { sceneApiRef.current?.applyFilters(filterDiscipline, hiddenDisciplines, filterKind, nlResult, searchHideUnrelated); }, [filterDiscipline, hiddenDisciplines, filterKind, nlResult, searchHideUnrelated]);
  useEffect(() => { sceneApiRef.current?.updateMatchLines(matchmakingEdges); }, [matchmakingEdges]);
  useEffect(() => { sceneApiRef.current?.updateQuestions(questionNodes); }, [questionNodes]);
  useEffect(() => { sceneApiRef.current?.updatePublications(publicationNodes); }, [publicationNodes]);
  useEffect(() => {
    sceneApiRef.current?.updateSelectionRing(selectedEntityId ? nodeById.get(selectedEntityId) || null : null);
  }, [selectedEntityId, nodeById]);

  useEffect(() => {
    if (flyToCommand) sceneApiRef.current?.flyTo(flyToCommand.pos);
  }, [flyToCommand]);
  useEffect(() => {
    if (resetCommand > 0) sceneApiRef.current?.resetCamera();
  }, [resetCommand]);
  useEffect(() => {
    if (perspectiveCommand) sceneApiRef.current?.triggerPerspectiveTransition(perspectiveCommand.perspective);
  }, [perspectiveCommand]);

  return (
    <div className="relative w-full h-full bg-[#060A13] overflow-hidden select-none" aria-label="Interactive 3D scientific universe canvas">
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Projected 3D Labels */}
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
                <div
                  className="font-serif text-[13px] font-medium tracking-wide drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)]"
                  style={{ color: lb.color || '#DCE7F7' }}
                >
                  {lb.text}
                </div>
                {lb.sub && (
                  <div className="font-mono text-[9.5px] text-[#9EB2CE] tabular-nums">{lb.sub}</div>
                )}
              </div>
            )}
            {lb.kind === 'funder' && (
              <div
                className="font-mono text-[10px] font-medium drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
                style={{ color: lb.color || '#EBD07A' }}
              >
                {lb.text}
              </div>
            )}
            {lb.kind === 'beacon' && (
              <div className="px-2.5 py-1 rounded bg-[#081220] border border-[#86EFAC]/50">
                <div className="font-serif text-sm text-white">{lb.text}</div>
                <div className="font-mono text-[10px] text-[#86EFAC]">{lb.sub}</div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Transition Banner */}
      {transitionStage && (
        <div className="pointer-events-none fixed inset-x-0 top-20 flex justify-center z-20 px-4">
          <div className="px-4 py-2 rounded-md bg-[#091220] border border-[#10B981]/50 text-xs font-mono text-[#F5EFE0]">
            {transitionStage}
          </div>
        </div>
      )}

      {/* Hover Tooltip */}
      {hoveredNode && !transitionStage && (
        <div
          className="pointer-events-none absolute z-20 max-w-[290px] rounded-md bg-[#09111E] border border-[#2B3B54] px-3 py-2 text-[11.5px] shadow-xl"
          style={{
            left: Math.min(hoveredNode.x + 14, (mountRef.current?.clientWidth || 1000) - 305),
            top: Math.max(14, hoveredNode.y - 10),
          }}
        >
          <div className="flex items-center gap-2">
            <EntityShapeGlyph kind={hoveredNode.record.kind} color={hoveredNode.record.classification.primaryColor} size={14} />
            <div className="font-semibold text-[#F1F5F9] leading-snug">{hoveredNode.record.label}</div>
          </div>
          <div className="font-mono text-[10px] text-[#8EA2BF] mt-1">{hoveredNode.record.subtitle}</div>
          <div className="flex items-center gap-1 mt-1.5 h-1.5 w-full rounded-full overflow-hidden bg-[#182233]">
            {hoveredNode.record.classification.mix.map((m) => (
              <div
                key={m.id}
                style={{ width: `${Math.max(6, m.weight * 100)}%`, backgroundColor: m.color }}
                className="h-full"
              />
            ))}
          </div>
          <div className="text-[10px] text-[#6E84A3] mt-1">
            {hoveredNode.record.entity.kind === 'project' ? projectDisciplineBasis(hoveredNode.record.entity.item, hoveredNode.record.classification) : hoveredNode.record.classification.basis === 'observed'
              ? 'Observed discipline labels'
              : hoveredNode.record.classification.basis === 'inferred'
                ? 'Inferred from title/text'
                : 'Unclassified / missing'}{' '}
            · Click to inspect
          </div>
        </div>
      )}
    </div>
  );
};


