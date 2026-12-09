// Local sentence embeddings with BGE small (384 dimensions), via transformers.js.
// The model is downloaded on first use and cached; the pipeline is loaded once per process.
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

// Where downloaded models are kept. The default is inside node_modules; a container sets
// MODEL_CACHE_DIR to a writable directory that can be a volume.
if (process.env.MODEL_CACHE_DIR) env.cacheDir = process.env.MODEL_CACHE_DIR;

export const MODEL_ID = 'Xenova/bge-small-en-v1.5';
export const DIMENSIONS = 384;
const QUERY_INSTRUCTION = 'Represent this sentence for searching relevant passages: ';

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

function getExtractor(): Promise<FeatureExtractionPipeline> {
  extractorPromise ??= pipeline('feature-extraction', MODEL_ID) as Promise<FeatureExtractionPipeline>;
  return extractorPromise;
}

async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await getExtractor();
  // BGE uses the [CLS] token as the sentence embedding; normalize gives unit (L2) length.
  const output = await extractor(texts, { pooling: 'cls', normalize: true });
  const vectors = output.tolist() as number[][];
  for (const v of vectors) {
    if (v.length !== DIMENSIONS) {
      throw new Error(`Expected ${DIMENSIONS}-dimensional embeddings, got ${v.length}`);
    }
  }
  return vectors;
}

/** Embed documents/passages as-is (no instruction prefix). */
export function embedPassages(texts: string[]): Promise<number[][]> {
  return embed(texts);
}

/** Embed a search query, with the BGE retrieval instruction prepended. */
export async function embedQuery(text: string): Promise<number[]> {
  const [v] = await embed([QUERY_INSTRUCTION + text]);
  return v!;
}
