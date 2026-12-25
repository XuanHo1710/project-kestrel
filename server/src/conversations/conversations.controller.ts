import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { ClientId } from '../common/client-id.decorator';
import { GenerationRegistry } from '../chat/generation.registry';
import { PageQuery, SearchQuery } from '../messages/message.dto';
import { MessagesService } from '../messages/messages.service';
import { ConversationsService } from './conversations.service';

class ListQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 20;
  @IsOptional() @IsString() cursor?: string;
}
class RenameDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 80)
  title: string;
}

@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
    private readonly generations: GenerationRegistry,
  ) {}

  @Get()
  list(@ClientId() clientId: string, @Query() query: ListQuery) {
    return this.conversations.list(clientId, query.limit, query.cursor);
  }

  @Patch(':id')
  rename(@ClientId() clientId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameDto) {
    return this.conversations.rename(clientId, id, dto.title);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@ClientId() clientId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.conversations.remove(clientId, id);
    this.generations.abortConversation(id);
  }

  @Get(':id/messages')
  async page(
    @ClientId() clientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PageQuery,
  ) {
    await this.conversations.assertOwner(clientId, id);
    return this.messages.page(id, query);
  }

  @Get(':id/messages/search')
  async search(
    @ClientId() clientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SearchQuery,
  ) {
    await this.conversations.assertOwner(clientId, id);
    return { items: await this.messages.search(id, query.q) };
  }
}
