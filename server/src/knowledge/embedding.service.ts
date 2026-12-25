import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import { config } from '../config';

const BATCH = 16;

/**
 * Runs multilingual-e5-small on the CPU, inside this process. It costs nothing, needs no key,
 * and lets a question in Vietnamese find an article in English.
 */
@Injectable()
export class EmbeddingService implements OnModuleInit {
  private readonly log = new Logger(EmbeddingService.name);
  private loading?: Promise<FeatureExtractionPipeline | null>;

  onModuleInit() {
    void this.load(); // Warm up without delaying the server's start.
  }

  passages(texts: string[]) {
    return this.embed(texts.map((t) => `passage: ${t}`));
  }

  async query(text: string): Promise<number[] | null> {
    return (await this.embed([`query: ${text}`]))?.[0] ?? null;
  }

  /** null means embeddings are off or the model could not load: callers use keyword search. */
  private async embed(texts: string[]): Promise<number[][] | null> {
    const extractor = await this.load();
    if (!extractor) return null;
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const output = await extractor(texts.slice(i, i + BATCH), { pooling: 'mean', normalize: true });
      vectors.push(...(output.tolist() as number[][]));
    }
    return vectors;
  }

  private load() {
    if (!config.embedding.enabled) return Promise.resolve(null);
    this.loading ??= (async () => {
      try {
        const { env, pipeline } = await import('@huggingface/transformers');
        env.cacheDir = config.embedding.cacheDir;
        const started = Date.now();
        const extractor = await pipeline('feature-extraction', config.embedding.model, { dtype: 'q8' });
        this.log.log(`Loaded ${config.embedding.model} in ${Date.now() - started} ms`);
        return extractor;
      } catch (error) {
        this.log.error(`Embedding model unavailable, using keyword search only: ${error}`);
        this.loading = undefined; // The next call tries again.
        return null;
      }
    })();
    return this.loading;
  }
}
