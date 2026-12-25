import { Body, Controller, Delete, Get, HttpCode, Param, Put, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiKeyGuard } from './api-key.guard';
import { UpsertDocumentDto } from './knowledge.dto';
import { KnowledgeService } from './knowledge.service';

/** The vector store's API. Only the Python job calls it. */
@Controller('kb/documents')
@UseGuards(ApiKeyGuard)
@SkipThrottle()
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get()
  manifest() {
    return this.knowledge.manifest();
  }

  @Put(':externalId')
  upsert(@Param('externalId') externalId: string, @Body() dto: UpsertDocumentDto) {
    return this.knowledge.upsert(externalId, dto);
  }

  @Delete(':externalId')
  @HttpCode(204)
  remove(@Param('externalId') externalId: string) {
    return this.knowledge.remove(externalId);
  }
}
