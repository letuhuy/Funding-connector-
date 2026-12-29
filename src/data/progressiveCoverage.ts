import type { AsehDataset, CoverageMetadata, ExpansionBatch, ExpansionManifest } from '../types/commons';
import { getCachedBatch, listCachedBatchIds, putCachedBatch } from './expansionCache';
import {
  buildDatasetObject,
  inflateGzip,
  loadBaselineAndManifest,
  verifyExpansionBytes,
} from './asehLoader';

export const COVERAGE_PRESETS = [1, 5, 10, 25, 50, 100] as const;

export interface CoverageLoadProgress {
  phase: 'checking-cache' | 'downloading' | 'decompressing' | 'sampling' | 'indexing' | 'done' | 'cancelled' | 'error';
  targetPercent: number;
  targetCount: number;
  loadedPoolCount: number;
  loadedBatches: number;
  neededBatches: number;
  totalBatches: number;
  cachedBatches: number;
  bytesDownloaded: number;
  label: string;
}

export interface ProgressiveSession {
  manifest: ExpansionManifest;
  orderedBatches: ExpansionBatch[];
  overviewLoaded: boolean;
  loadedBatchIds: Set<string>;
  poolById: Map<string, any>;
  /** Monotonic selection order kept across slider increases in this session */
  selectedOrder: string[];
  selectedSet: Set<string>;
  currentPercent: number;
  bytesDownloaded: number;
}

export function hash32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getBatchProviderAndYear(batch: ExpansionBatch): { provider: string; year: string } {
  const parts = batch.id.split('-');
  return { provider: parts[0] || 'other', year: parts[1] || 'unknown' };
}

/**
 * Deterministic stratified batch order across all non-overview batches.
 * Interleaves providers (NIH, CORDIS, etc.) proportionally and cycles evenly across years
 * so progressive downloads immediately span all available providers and years.
 */
export function orderBatchesStratified(batches: ExpansionBatch[]): ExpansionBatch[] {
  const nonOverview = batches.filter((b) => !b.overview);
  const byProvider = new Map<string, Map<string, ExpansionBatch[]>>();

  for (const b of nonOverview) {
    const { provider, year } = getBatchProviderAndYear(b);
    let yMap = byProvider.get(provider);
    if (!yMap) { yMap = new Map(); byProvider.set(provider, yMap); }
    let list = yMap.get(year);
    if (!list) { list = []; yMap.set(year, list); }
    list.push(b);
  }

  // Build one deterministic interleaved queue per provider cycling through years
  const providerQueues: Array<{ provider: string; queue: ExpansionBatch[]; totalCount: number; taken: number }> = [];
  for (const [provider, yMap] of [...byProvider.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const years = [...yMap.keys()].sort();
    for (const y of years) {
      yMap.get(y)!.sort((a, b) => a.id.localeCompare(b.id));
    }
    const queue: ExpansionBatch[] = [];
    let added = true;
    let round = 0;
    while (added) {
      added = false;
      for (const y of years) {
        const list = yMap.get(y)!;
        if (round < list.length) {
          queue.push(list[round]);
          added = true;
        }
      }
      round += 1;
    }
    const totalCount = queue.reduce((s, b) => s + b.count, 0);
    providerQueues.push({ provider, queue, totalCount, taken: 0 });
  }

  const grandTotal = providerQueues.reduce((s, p) => s + p.totalCount, 0) || 1;
  const result: ExpansionBatch[] = [];
  const cursor = providerQueues.map(() => 0);

  // Pick next batch from the provider furthest behind its proportional share
  while (result.length < nonOverview.length) {
    let bestIdx = -1;
    let bestDeficit = -Infinity;
    for (let i = 0; i < providerQueues.length; i++) {
      const pq = providerQueues[i];
      if (cursor[i] >= pq.queue.length) continue;
      const targetShare = pq.totalCount / grandTotal;
      const currentShare = result.length === 0 ? 0 : pq.taken / Math.max(1, result.reduce((s, b) => s + b.count, 0));
      const deficit = targetShare - currentShare;
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const chosen = providerQueues[bestIdx].queue[cursor[bestIdx]++];
    providerQueues[bestIdx].taken += chosen.count;
    result.push(chosen);
  }
  return result;
}

/**
 * Derive an honest stratum key without fabricating missing fields.
 * Missing disciplines, agencies, orgs, and regions stay explicitly tagged as unclassified/unknown.
 */
export function computeStratumKey(p: any): string {
  const provider = p.provider || 'unknown';
  const year = p.year && String(p.year).trim() ? String(p.year).trim() : 'unknown';
  const cat = (p.sourceCategory || (p.discipline && p.discipline !== 'Unclassified' ? p.discipline : '') || 'unclassified')
    .toString()
    .slice(0, 18)
    .toLowerCase();
  const funder = (p.funders?.[0]?.name || 'unattributed').toString().slice(0, 20).toLowerCase();
  const orgRaw = (p.orgs?.[0]?.name || '').toString().toLowerCase();
  // Keep geography honest: only coarse provider/url domain token if explicitly present, never invent a country
  let geo = 'unspecified';
  if (provider === 'CORDIS') geo = 'EU-CORDIS';
  else if (provider === 'NIH') geo = 'US-NIH';
  else if (orgRaw.includes('university')) geo = 'org:univ';
  return `${provider}|${year}|${cat}|${funder}|${geo}`;
}

/**
 * Deterministic stratified sampling over `pool` returning up to `targetCount` records.
 * Preserves any `existingIds` already selected in this session so increasing coverage is
 * strictly monotonic (no churn / replacement of previously loaded records).
 */
export function selectStratifiedRecords(
  pool: any[],
  targetCount: number,
  existingSelectedIds?: string[]
): { selected: any[]; selectedOrder: string[] } {
  const safeTarget = Math.max(0, Math.min(pool.length, targetCount));
  if (safeTarget === pool.length) {
    const order = pool.map((p) => p.id);
    return { selected: pool, selectedOrder: order };
  }

  const byId = new Map<string, any>();
  for (const p of pool) byId.set(p.id, p);

  const selectedOrder: string[] = [];
  const selectedSet = new Set<string>();

  // Step 1: Preserve existing monotonic prefix if present
  if (existingSelectedIds && existingSelectedIds.length > 0) {
    for (const id of existingSelectedIds) {
      if (selectedOrder.length >= safeTarget) break;
      if (byId.has(id) && !selectedSet.has(id)) {
        selectedSet.add(id);
        selectedOrder.push(id);
      }
    }
  }

  if (selectedOrder.length >= safeTarget) {
    return {
      selected: selectedOrder.map((id) => byId.get(id)!),
      selectedOrder,
    };
  }

  // Step 2: Build deterministic stratified buckets for remaining candidates
  const remainingNeeded = safeTarget - selectedOrder.length;
  const strata = new Map<string, Array<{ id: string; h: number }>>();
  for (const p of pool) {
    if (selectedSet.has(p.id)) continue;
    const key = computeStratumKey(p);
    let bucket = strata.get(key);
    if (!bucket) { bucket = []; strata.set(key, bucket); }
    bucket.push({ id: p.id, h: hash32(p.id) });
  }

  // Sort strata deterministically, and sort records inside each stratum by hash32(id)
  const sortedStrata = [...strata.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, items]) => {
      items.sort((a, b) => a.h - b.h);
      return { key, items, idx: 0 };
    });

  // Compute fractional priority rank across all strata: i / size gives proportional coverage
  // across small & large strata alike without dropping rare disciplines, funders, or years.
  const ranked: Array<{ id: string; rank: number; stratumTie: number }> = [];
  for (const s of sortedStrata) {
    const len = s.items.length;
    const tie = hash32(s.key) / 0xffffffff;
    for (let i = 0; i < len; i++) {
      ranked.push({
        id: s.items[i].id,
        // Small jitter from stratum size ensures at least 1 record from rare strata early
        rank: (i + 0.35 + (s.items[i].h % 1000) / 10000) / len,
        stratumTie: tie,
      });
    }
  }

  ranked.sort((a, b) => a.rank - b.rank || a.stratumTie - b.stratumTie);

  for (let i = 0; i < remainingNeeded && i < ranked.length; i++) {
    const id = ranked[i].id;
    selectedSet.add(id);
    selectedOrder.push(id);
  }

  return {
    selected: selectedOrder.map((id) => byId.get(id)!),
    selectedOrder,
  };
}

/**
 * Computes transparent distribution metrics across provider, year, and classification presence.
 */
export function summarizeStrata(projects: any[]): {
  byProvider: Record<string, number>;
  years: number;
  withAmount: number;
  unclassified: number;
} {
  const byProvider: Record<string, number> = {};
  const yearSet = new Set<string>();
  let withAmount = 0;
  let unclassified = 0;
  for (const p of projects) {
    const prov = p.provider || 'Unknown';
    byProvider[prov] = (byProvider[prov] || 0) + 1;
    if (p.year) yearSet.add(String(p.year));
    if (p.amount !== null && p.amount !== undefined && p.amount !== '') withAmount += 1;
    if (!p.discipline || p.discipline === 'Unclassified' || p.discipline === 'Unknown') unclassified += 1;
  }
  return { byProvider, years: yearSet.size, withAmount, unclassified };
}

async function fetchOrLoadBatch(
  batch: ExpansionBatch,
  signal?: AbortSignal
): Promise<{ records: any[]; downloadedBytes: number; fromCache: boolean }> {
  const cached = await getCachedBatch(batch.id, batch.sha256, batch.decodedSha256);
  if (cached) {
    const text = cached.compressed
      ? await inflateGzip(cached.bytes)
      : new TextDecoder().decode(cached.bytes);
    const records = JSON.parse(text);
    if (Array.isArray(records) && records.length === batch.count) {
      return { records, downloadedBytes: 0, fromCache: true };
    }
  }

  const res = await fetch(`./expansion/${batch.path}`, { signal });
  if (!res.ok) throw new Error(`Expansion batch unavailable (${batch.id}, HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const { compressed } = await verifyExpansionBytes(bytes, batch);

  // Cache compressed/verified bytes in IndexedDB asynchronously
  void putCachedBatch({
    id: batch.id,
    sha256: batch.sha256,
    decodedSha256: batch.decodedSha256,
    compressed,
    count: batch.count,
    bytes,
    savedAt: Date.now(),
  });

  const text = compressed ? await inflateGzip(bytes) : new TextDecoder().decode(bytes);
  const records = JSON.parse(text);
  if (!Array.isArray(records) || records.length !== batch.count) {
    throw new Error(`Expansion batch count mismatch (${batch.id}).`);
  }
  return { records, downloadedBytes: bytes.length, fromCache: false };
}

export async function createInitialProgressiveSession(
  onProgress?: (progress: number, label: string) => void
): Promise<{
  session: ProgressiveSession;
  dataset: AsehDataset;
}> {
  const { rawBase, expansion } = await loadBaselineAndManifest(onProgress);
  const orderedBatches = orderBatchesStratified(expansion.batches);
  const overviewBatch = expansion.batches.find((b) => b.overview);
  const poolById = new Map<string, any>();
  let bytesDownloaded = 0;

  if (overviewBatch) {
    onProgress?.(88, 'Loading Scientific Universe overview…');
    try {
      const { records, downloadedBytes } = await fetchOrLoadBatch(overviewBatch);
      bytesDownloaded += downloadedBytes;
      for (const r of records) poolById.set(r.id, r);
    } catch (err) {
      console.warn('Overview batch failed; continuing with baseline dataset:', err);
    }
  }

  onProgress?.(95, 'Indexing projects, opportunities, and relationships…');
  const available = expansion.counts.project;
  const cachedIds = await listCachedBatchIds().catch(() => new Set<string>());
  const initialPercent =
    poolById.size > 0
      ? Math.max(1, Math.min(100, Math.round((poolById.size / Math.max(1, available)) * 100)))
      : 1;
  const poolArray = [...poolById.values()];
  const { selected, selectedOrder } = selectStratifiedRecords(poolArray, poolArray.length);

  const session: ProgressiveSession = {
    manifest: expansion,
    orderedBatches,
    overviewLoaded: Boolean(overviewBatch),
    loadedBatchIds: new Set(),
    poolById,
    selectedOrder,
    selectedSet: new Set(selectedOrder),
    currentPercent: initialPercent,
    bytesDownloaded,
  };

  const summary = summarizeStrata(selected);
  const coverage: CoverageMetadata = {
    percent: initialPercent,
    availableInternational: available,
    loadedInternationalPool: poolById.size,
    selectedInternational: selected.length,
    baselineProjects: (rawBase.projects || []).length,
    loadedBatches: 0,
    cachedBatches: [...cachedIds].filter((id) => id !== 'overview').length,
    totalBatches: orderedBatches.length,
    providersLoaded: summary.byProvider,
    yearsLoaded: summary.years,
    searchScope: 'loaded_subset',
    isFullArchive: false,
  };

  const dataset = buildDatasetObject(rawBase, expansion, selected, 'overview', coverage);
  return { session, dataset };
}

export function getTargetCountForPercent(manifest: ExpansionManifest, percent: number): number {
  const clamped = Math.max(1, Math.min(100, Math.round(percent)));
  if (clamped >= 100) return manifest.counts.project;
  return Math.max(1, Math.round((manifest.counts.project * clamped) / 100));
}

/**
 * Progressively loads additional batches (or resamples monotonically from the already-loaded pool)
 * to reach `targetPercent` (1..100). Emits live progress updates, yields to the UI thread,
 * caches every downloaded batch in IndexedDB, and supports clean AbortSignal cancellation.
 */
export async function applyCoverageTarget(
  session: ProgressiveSession,
  targetPercent: number,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: CoverageLoadProgress) => void;
    onPartialDataset?: (dataset: AsehDataset) => void;
  } = {}
): Promise<{ dataset: AsehDataset; cancelled: boolean; percent: number }> {
  const { signal, onProgress, onPartialDataset } = options;
  const clamped = Math.max(1, Math.min(100, Math.round(targetPercent)));
  const available = session.manifest.counts.project;
  const targetCount = getTargetCountForPercent(session.manifest, clamped);
  const { rawBase, expansion } = await loadBaselineAndManifest();
  const totalBatches = session.orderedBatches.length;

  const makeCoverage = (
    selected: any[],
    cachedCount: number,
    effectivePercent: number
  ): CoverageMetadata => {
    const summary = summarizeStrata(selected);
    const full = session.loadedBatchIds.size >= totalBatches && selected.length >= available;
    return {
      percent: effectivePercent,
      availableInternational: available,
      loadedInternationalPool: session.poolById.size,
      selectedInternational: selected.length,
      baselineProjects: (rawBase.projects || []).length,
      loadedBatches: session.loadedBatchIds.size,
      cachedBatches: cachedCount,
      totalBatches,
      providersLoaded: summary.byProvider,
      yearsLoaded: summary.years,
      searchScope: full ? 'full_archive' : 'loaded_subset',
      isFullArchive: full,
    };
  };

  // Fast path: if already downloaded enough distinct international records in pool (e.g. 1% -> overview, or sliding down)
  if (session.poolById.size >= targetCount) {
    onProgress?.({
      phase: 'sampling',
      targetPercent: clamped,
      targetCount,
      loadedPoolCount: session.poolById.size,
      loadedBatches: session.loadedBatchIds.size,
      neededBatches: 0,
      totalBatches,
      cachedBatches: (await listCachedBatchIds()).size,
      bytesDownloaded: session.bytesDownloaded,
      label: `Selecting ${targetCount.toLocaleString('en-US')} stratified records…`,
    });
    const poolArray = [...session.poolById.values()];
    const preserve = clamped >= session.currentPercent ? session.selectedOrder : undefined;
    const { selected, selectedOrder } = selectStratifiedRecords(poolArray, targetCount, preserve);
    session.selectedOrder = selectedOrder;
    session.selectedSet = new Set(selectedOrder);
    session.currentPercent = clamped;
    const cachedIds = await listCachedBatchIds();
    const coverage = makeCoverage(selected, [...cachedIds].filter((id) => id !== 'overview').length, clamped);
    const dataset = buildDatasetObject(rawBase, expansion, selected, `coverage-${clamped}`, coverage);
    onProgress?.({
      phase: 'done',
      targetPercent: clamped,
      targetCount,
      loadedPoolCount: session.poolById.size,
      loadedBatches: session.loadedBatchIds.size,
      neededBatches: 0,
      totalBatches,
      cachedBatches: coverage.cachedBatches,
      bytesDownloaded: session.bytesDownloaded,
      label: 'Ready',
    });
    return { dataset, cancelled: false, percent: clamped };
  }

  // Determine exact ordered batches needed to hit targetCount (or all remaining for 100%)
  const batchesToLoad: ExpansionBatch[] = [];
  let projected = session.poolById.size;
  for (const b of session.orderedBatches) {
    if (session.loadedBatchIds.has(b.id)) continue;
    batchesToLoad.push(b);
    projected += b.count;
    if (clamped < 100 && projected >= targetCount * 1.04) break;
  }

  let cancelled = false;
  let downloadedSoFar = 0;
  const cachedIds = await listCachedBatchIds();
  const CONCURRENCY = 3;

  for (let i = 0; i < batchesToLoad.length; i += CONCURRENCY) {
    if (signal?.aborted) { cancelled = true; break; }
    const slice = batchesToLoad.slice(i, i + CONCURRENCY);
    onProgress?.({
      phase: 'downloading',
      targetPercent: clamped,
      targetCount,
      loadedPoolCount: session.poolById.size,
      loadedBatches: session.loadedBatchIds.size,
      neededBatches: batchesToLoad.length,
      totalBatches,
      cachedBatches: [...cachedIds].filter((id) => id !== 'overview').length,
      bytesDownloaded: session.bytesDownloaded + downloadedSoFar,
      label: `Loading batch ${Math.min(i + slice.length, batchesToLoad.length)}/${batchesToLoad.length}…`,
    });

    let settled: Array<{ batch: ExpansionBatch; records: any[]; downloadedBytes: number }>;
    try {
      settled = await Promise.all(
        slice.map(async (batch) => {
          const { records, downloadedBytes } = await fetchOrLoadBatch(batch, signal);
          cachedIds.add(batch.id);
          return { batch, records, downloadedBytes };
        })
      );
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError') {
        cancelled = true;
        break;
      }
      throw err;
    }

    for (const item of settled) {
      downloadedSoFar += item.downloadedBytes;
      session.loadedBatchIds.add(item.batch.id);
      for (const r of item.records) {
        if (!session.poolById.has(r.id)) {
          session.poolById.set(r.id, r);
        }
      }
    }

    // Yield to browser UI thread so slider, cancel button, and pan/zoom stay responsive
    await new Promise((r) => setTimeout(r, 0));

    // Emit intermediate dataset snapshots every ~12 batches for live progressive growth
    if (onPartialDataset && (i + CONCURRENCY) % 12 === 0 && session.poolById.size < targetCount) {
      const partialPool = [...session.poolById.values()];
      const { selected, selectedOrder } = selectStratifiedRecords(
        partialPool,
        Math.min(partialPool.length, targetCount),
        session.selectedOrder
      );
      session.selectedOrder = selectedOrder;
      session.selectedSet = new Set(selectedOrder);
      const partialPct = Math.max(1, Math.min(99, Math.round((selected.length / Math.max(1, available)) * 100)));
      const cov = makeCoverage(selected, [...cachedIds].filter((id) => id !== 'overview').length, partialPct);
      onPartialDataset(buildDatasetObject(rawBase, expansion, selected, `coverage-${partialPct}`, cov));
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  session.bytesDownloaded += downloadedSoFar;

  // Final stratified selection from whatever is loaded (honest exact percent if cancelled!)
  const finalPool = [...session.poolById.values()];
  const finalTarget = cancelled
    ? finalPool.length
    : clamped >= 100
      ? finalPool.length
      : Math.min(finalPool.length, targetCount);

  onProgress?.({
    phase: 'indexing',
    targetPercent: clamped,
    targetCount,
    loadedPoolCount: finalPool.length,
    loadedBatches: session.loadedBatchIds.size,
    neededBatches: batchesToLoad.length,
    totalBatches,
    cachedBatches: [...cachedIds].filter((id) => id !== 'overview').length,
    bytesDownloaded: session.bytesDownloaded,
    label: cancelled
      ? `Cancelled · keeping ${finalTarget.toLocaleString('en-US')} loaded records`
      : `Indexing ${finalTarget.toLocaleString('en-US')} records…`,
  });

  await new Promise((r) => setTimeout(r, 0));

  const { selected, selectedOrder } = selectStratifiedRecords(
    finalPool,
    finalTarget,
    session.selectedOrder
  );
  session.selectedOrder = selectedOrder;
  session.selectedSet = new Set(selectedOrder);
  const actualPercent = cancelled
    ? Math.max(1, Math.min(100, Math.round((selected.length / Math.max(1, available)) * 100)))
    : clamped;
  session.currentPercent = actualPercent;

  const coverage = makeCoverage(selected, [...cachedIds].filter((id) => id !== 'overview').length, actualPercent);
  const dataset = buildDatasetObject(
    rawBase,
    expansion,
    selected,
    coverage.isFullArchive ? 'coverage-100' : `coverage-${actualPercent}`,
    coverage
  );

  onProgress?.({
    phase: cancelled ? 'cancelled' : 'done',
    targetPercent: actualPercent,
    targetCount: finalTarget,
    loadedPoolCount: finalPool.length,
    loadedBatches: session.loadedBatchIds.size,
    neededBatches: batchesToLoad.length,
    totalBatches,
    cachedBatches: coverage.cachedBatches,
    bytesDownloaded: session.bytesDownloaded,
    label: cancelled ? 'Download cancelled' : 'Ready',
  });

  return { dataset, cancelled, percent: actualPercent };
}
