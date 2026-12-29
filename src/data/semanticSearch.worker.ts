import { loadSemanticModel, rankSemanticCorpus, type SemanticDocument, type StaticSemanticModel } from './semanticModel';

type Request = {
  id: number;
  query: string;
  base: string;
  docs?: SemanticDocument[];
  mode?: 'append' | 'reset';
  maxDocs?: number;
};

const DEFAULT_MAX_SEMANTIC_DOCS = 60_000;

let modelPromise: Promise<StaticSemanticModel> | null = null;
let newest = 0;

// Incremental persistent index state inside the worker
let docIdToIdx = new Map<string, number>();
let docsMeta: Array<Pick<SemanticDocument, 'id' | 'kind'>> = [];
let vectorChunks: Float32Array[] = [];
let flatVectors: Float32Array | null = null;
let flatVectorsCount = 0;
let vectorDim = 0;
let totalCandidateDocs = 0;
let indexQueue: Promise<void> = Promise.resolve();

function resetIndex() {
  docIdToIdx = new Map();
  docsMeta = [];
  vectorChunks = [];
  flatVectors = null;
  flatVectorsCount = 0;
  totalCandidateDocs = 0;
}

function materializeFlatVectors(): Float32Array {
  if (flatVectors && flatVectorsCount === docsMeta.length) return flatVectors;
  const total = docsMeta.length;
  const out = new Float32Array(total * vectorDim);
  let offset = 0;
  for (const chunk of vectorChunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  flatVectors = out;
  flatVectorsCount = total;
  return out;
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const req = event.data;
  newest = req.id;
  const maxDocs = Math.max(1000, req.maxDocs ?? DEFAULT_MAX_SEMANTIC_DOCS);

  try {
    if (!modelPromise) {
      self.postMessage({ id: req.id, status: 'loading' });
      modelPromise = loadSemanticModel(req.base);
    }
    const model = await modelPromise;
    vectorDim = model.manifest.dimensions;

    if (req.mode === 'reset') {
      resetIndex();
    }

    if (req.docs && req.docs.length > 0) {
      const incoming = req.docs;
      totalCandidateDocs = Math.max(totalCandidateDocs, incoming.length);
      indexQueue = indexQueue.then(async () => {
        const remainingBudget = Math.max(0, maxDocs - docsMeta.length);
        const toAdd: SemanticDocument[] = [];
        for (let i = 0; i < incoming.length; i++) {
          const doc = incoming[i];
          if (docIdToIdx.has(doc.id)) continue;
          if (toAdd.length >= remainingBudget) break;
          toAdd.push(doc);
        }

        if (toAdd.length === 0) return;

        const chunkVecs = new Float32Array(toAdd.length * vectorDim);
        const startTime = performance.now();
        for (let i = 0; i < toAdd.length; i++) {
          const doc = toAdd[i];
          const emb = model.embed(doc.text);
          chunkVecs.set(emb, i * vectorDim);
          docIdToIdx.set(doc.id, docsMeta.length);
          docsMeta.push({ id: doc.id, kind: doc.kind });

          if (i % 400 === 0 || performance.now() - startTime > 32) {
            self.postMessage({
              id: newest,
              status: 'indexing',
              progress: Math.round((100 * (i + 1)) / toAdd.length),
              indexedCount: docsMeta.length,
              totalDocs: totalCandidateDocs,
              capped: totalCandidateDocs > maxDocs,
            });
            await new Promise((r) => setTimeout(r, 0));
          }
        }
        vectorChunks.push(chunkVecs);
        flatVectors = null; // invalidate cached flat matrix so next query merges chunk
      });
    }

    await indexQueue;
    if (req.id !== newest) return;

    const vectors = materializeFlatVectors();
    const hits = req.query.trim()
      ? rankSemanticCorpus(model.embed(req.query), vectors, docsMeta, vectorDim)
      : [];

    self.postMessage({
      id: req.id,
      status: 'ready',
      hits,
      indexedCount: docsMeta.length,
      totalDocs: totalCandidateDocs || docsMeta.length,
      capped: (totalCandidateDocs || docsMeta.length) > docsMeta.length,
    });
  } catch (error) {
    modelPromise = null;
    resetIndex();
    self.postMessage({ id: req.id, status: 'error', error: String(error) });
  }
};
