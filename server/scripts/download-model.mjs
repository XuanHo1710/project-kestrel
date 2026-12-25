// Runs while the Docker image is built, so the container starts without a download.
import { env, pipeline } from '@huggingface/transformers';

env.cacheDir = process.env.MODEL_CACHE_DIR ?? './.models';
const model = process.env.EMBEDDING_MODEL ?? 'Xenova/multilingual-e5-small';
await pipeline('feature-extraction', model, { dtype: 'q8' });
console.log(`Saved ${model} to ${env.cacheDir}`);
