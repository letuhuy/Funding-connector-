import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  // Drop UV attributes if mismatched so mergeGeometries never returns null
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

/**
 * Radiant 3D multipointed starburst for Funding Agencies & Philanthropic Foundations.
 * Combines a faceted icosahedral core with 6 primary axial spikes and 8 secondary
 * diagonal spikes so the star silhouette reads clearly from every viewing angle.
 * Merged into a single BufferGeometry (~136 triangles) for ONE InstancedMesh draw call.
 */
export function createFunderStarburstGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const disposables: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  const core = new THREE.IcosahedronGeometry(0.56, 1);
  disposables.push(core);
  parts.push(normalizeForMerge(core));

  const addSpike = (vx: number, vy: number, vz: number, radius: number, height: number, baseOffset: number) => {
    const spike = new THREE.ConeGeometry(radius, height, 4, 1, true);
    spike.translate(0, baseOffset + height * 0.5, 0);
    dir.set(vx, vy, vz).normalize();
    quat.setFromUnitVectors(up, dir);
    spike.applyQuaternion(quat);
    disposables.push(spike);
    parts.push(normalizeForMerge(spike));
  };

  // 6 primary axial rays (reach ~1.54)
  const axial: Array<[number, number, number]> = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  for (const [x, y, z] of axial) {
    addSpike(x, y, z, 0.23, 1.18, 0.36);
  }

  // 8 secondary diagonal rays (reach ~1.22)
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        addSpike(x, y, z, 0.18, 0.86, 0.36);
      }
    }
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  disposables.forEach((d) => d.dispose());

  if (!merged) {
    throw new Error('Failed to merge funder starburst geometry');
  }
  merged.center();
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Stylized minimalist 3D human sculpture for Scientists & Researchers.
 * Recognizable head, neck, tapered torso, angled arms, and two grounded legs.
 * Merged into a single BufferGeometry so thousands render at 60fps in ONE InstancedMesh draw call!
 */
export function createScientistHumanGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Head (sculpted sphere)
  const head = new THREE.SphereGeometry(0.32, 12, 10);
  head.translate(0, 1.38, 0);
  parts.push(normalizeForMerge(head));

  // Subtle neck
  const neck = new THREE.CylinderGeometry(0.11, 0.13, 0.16, 8);
  neck.translate(0, 1.04, 0);
  parts.push(normalizeForMerge(neck));

  // Tapered sculptural torso (wider shoulders, slim waist)
  const torso = new THREE.CylinderGeometry(0.34, 0.22, 0.78, 10);
  torso.scale(1.15, 1, 0.68);
  torso.translate(0, 0.6, 0);
  parts.push(normalizeForMerge(torso));

  // Left & Right slightly angled arms
  const leftArm = new THREE.CapsuleGeometry(0.085, 0.54, 4, 6);
  leftArm.rotateZ(0.22);
  leftArm.translate(-0.44, 0.58, 0);
  parts.push(normalizeForMerge(leftArm));

  const rightArm = new THREE.CapsuleGeometry(0.085, 0.54, 4, 6);
  rightArm.rotateZ(-0.22);
  rightArm.translate(0.44, 0.58, 0);
  parts.push(normalizeForMerge(rightArm));

  // Left & Right legs grounded slightly apart
  const leftLeg = new THREE.CapsuleGeometry(0.095, 0.64, 4, 6);
  leftLeg.rotateZ(-0.04);
  leftLeg.translate(-0.145, -0.18, 0);
  parts.push(normalizeForMerge(leftLeg));

  const rightLeg = new THREE.CapsuleGeometry(0.095, 0.64, 4, 6);
  rightLeg.rotateZ(0.04);
  rightLeg.translate(0.145, -0.18, 0);
  parts.push(normalizeForMerge(rightLeg));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  head.dispose();
  neck.dispose();
  torso.dispose();
  leftArm.dispose();
  rightArm.dispose();
  leftLeg.dispose();
  rightLeg.dispose();

  if (!merged) {
    throw new Error('Failed to merge scientist human sculpture geometry');
  }
  merged.center();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Simplified head-and-shoulders silhouette bust for distant LOD rendering of scientists.
 * Keeps scientists immediately distinguishable from cubes, spheres, and starbursts at all distances!
 */
export function createScientistBustLodGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const head = new THREE.SphereGeometry(0.42, 8, 6);
  head.translate(0, 0.62, 0);
  parts.push(normalizeForMerge(head));

  const shoulders = new THREE.CylinderGeometry(0.48, 0.28, 0.65, 8);
  shoulders.scale(1.25, 1, 0.72);
  shoulders.translate(0, -0.1, 0);
  parts.push(normalizeForMerge(shoulders));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  head.dispose();
  shoulders.dispose();

  if (!merged) {
    return new THREE.SphereGeometry(0.6, 8, 6);
  }
  merged.center();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Crisp architectural Cube for Research Organizations & Universities.
 */
export function createInstitutionCubeGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1.5, 1.5, 1.5);
  const nonIndexed = g.toNonIndexed();
  nonIndexed.computeVertexNormals();
  g.dispose();
  return nonIndexed;
}

/**
 * Smooth Sphere for Research Projects.
 */
export function createProjectSphereGeometry(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.95, 12, 10);
}

/**
 * Luminous Ring (Torus) for Open Funding Opportunities.
 * Tilted slightly so it reads unmistakably as a ring from both top-down and side angles!
 */
export function createOpportunityRingGeometry(): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(1.1, 0.24, 12, 28);
  g.rotateX(Math.PI * 0.28);
  g.computeBoundingSphere();
  return g;
}
