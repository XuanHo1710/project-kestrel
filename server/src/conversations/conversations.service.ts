import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiError } from '../common/api-error';
import { decodeCursor, encodeCursor } from '../common/cursor';
import { Conversation } from './conversation.entity';

export const toConversationView = (c: Conversation) => ({
  id: c.id,
  title: c.title,
  updatedAt: c.updatedAt,
});

@Injectable()
export class ConversationsService {
  constructor(@InjectRepository(Conversation) private readonly repo: Repository<Conversation>) {}

  async list(clientId: string, limit: number, cursor?: string) {
    const query = this.repo
      .createQueryBuilder('c')
      .where('c.client_id = :clientId', { clientId })
      .orderBy('c.updated_at', 'DESC')
      .addOrderBy('c.id', 'DESC')
      .limit(limit + 1);
    if (cursor) {
      const [at, id] = decodeCursor(cursor, [/^\d{4}-\d\d-\d\dT[\d:.]+Z$/, /^[0-9a-f-]{36}$/]);
      query.andWhere('(c.updated_at, c.id) < (:at, :id)', { at, id });
    }
    const rows = await query.getMany();
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items: items.map(toConversationView),
      nextCursor:
        rows.length > limit && last ? encodeCursor(last.updatedAt.toISOString(), last.id) : null,
    };
  }

  /** Someone else's conversation looks the same as one that does not exist. */
  async assertOwner(clientId: string, id: string): Promise<Conversation> {
    const found = await this.repo.findOneBy({ id, clientId });
    if (!found) throw new ApiError(404, 'not_found', 'Conversation not found');
    return found;
  }

  async rename(clientId: string, id: string, title: string) {
    const conversation = await this.assertOwner(clientId, id);
    await this.repo.update(id, { title });
    return toConversationView({ ...conversation, title });
  }

  async remove(clientId: string, id: string) {
    await this.assertOwner(clientId, id);
    await this.repo.delete(id);
  }
}
