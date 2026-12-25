import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { config } from './config';
import { KnowledgeService } from './knowledge/knowledge.service';

@Controller('status')
@SkipThrottle()
export class AppController {
  constructor(private readonly knowledge: KnowledgeService) {}

  /** Health check, and what the web app needs to explain a missing key or an empty library. */
  @Get()
  async status() {
    return {
      model: config.llm.apiKey ? config.llm.models[0] : null,
      ...(await this.knowledge.stats()),
    };
  }
}
