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
 * Faceted crystalline octahedron for Funding Agencies & Philanthropic Foundations.
 * Sharp flat normals give unmistakable crystalline gemstone facets from every angle.
 */
export function createFunderCrystalGeometry(): THREE.BufferGeometry {
  const base = new THREE.OctahedronGeometry(1.15, 0);
  const nonIndexed = base.toNonIndexed();
  nonIndexed.scale(1, 1.28, 1);
  nonIndexed.computeVertexNormals();
  base.dispose();
  return nonIndexed;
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
 * Keeps scientists immediately distinguishable from cubes, spheres, and octahedrons at all distances!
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
