import { Injectable } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import { Passage } from '../../knowledge/knowledge.service';

/**
 * Stands in while ZAI_API_KEY is empty, so the whole app can be tried without a key.
 * It writes nothing of its own: it streams the best matching passage from the documents.
 */
@Injectable()
export class DemoClient {
  async *stream(passages: Passage[], signal: AbortSignal): AsyncGenerator<string> {
    const best = passages[0];
    const answer = best
      ? `**${best.heading}**\n\n${best.content}\n\nArticle URL: ${best.url}`
      : 'No matching passage in the documents.';
    for (const word of answer.match(/\s*\S+/g) ?? []) {
      await sleep(25, undefined, { signal });
      yield word;
    }
  }
}
