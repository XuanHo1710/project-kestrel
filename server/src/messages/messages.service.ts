import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThan, Repository } from 'typeorm';
import { ApiError } from '../common/api-error';
import { decodeCursor } from '../common/cursor';
import { MessageView, PageQuery, toMessageView } from './message.dto';
import { Message } from './message.entity';

export interface MessagePage {
  /** Always oldest first, whichever direction was asked for. */
  items: MessageView[];
  hasOlder: boolean;
  hasNewer: boolean;
}

@Injectable()
export class MessagesService {
  constructor(@InjectRepository(Message) private readonly messages: Repository<Message>) {}

  /**
   * Keyset pagination in both directions. The web app opens at the end (default), pages up
   * with `before`, pages down with `after`, and jumps with `from=start` or `around`.
   */
  async page(conversationId: string, query: PageQuery): Promise<MessagePage> {
    if ([query.before, query.after, query.around, query.from].filter(Boolean).length > 1) {
      throw new ApiError(400, 'bad_query', 'Use only one of before, after, around, from');
    }
    const { limit } = query;

    if (query.around) return this.around(conversationId, query.around, limit);

    if (query.after || query.from === 'start') {
      const { rows, more } = await this.below(conversationId, limit, query.after && seqOf(query.after));
      return { items: rows.map(toMessageView), hasOlder: !!query.after, hasNewer: more };
    }

    const { rows, more } = await this.above(conversationId, limit, query.before && seqOf(query.before));
    return { items: rows.map(toMessageView), hasOlder: more, hasNewer: !!query.before };
  }

  async search(conversationId: string, text: string): Promise<MessageView[]> {
    const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await this.messages
      .createQueryBuilder('m')
      .where('m.conversation_id = :conversationId', { conversationId })
      // Accent-insensitive, so "man hinh" finds "màn hình".
      .andWhere('unaccent(m.content) ILIKE unaccent(:pattern)', { pattern })
      .orderBy('m.seq', 'DESC')
      .limit(30)
      .getMany();
    return rows.map(toMessageView);
  }

  private async around(conversationId: string, id: string, limit: number): Promise<MessagePage> {
    const target = await this.messages.findOneBy({ id, conversationId });
    if (!target) throw new ApiError(404, 'not_found', 'Message not found');
    const half = Math.max(1, Math.floor(limit / 2));
    const [above, below] = await Promise.all([
      this.above(conversationId, half, target.seq),
      this.below(conversationId, half, target.seq),
    ]);
    return {
      items: [...above.rows, target, ...below.rows].map(toMessageView),
      hasOlder: above.more,
      hasNewer: below.more,
    };
  }

  /** Reads one row more than asked: its presence tells whether another page exists. */
  private async above(conversationId: string, limit: number, seq?: string) {
    const rows = await this.messages.find({
      where: { conversationId, ...(seq && { seq: LessThan(seq) }) },
      order: { seq: 'DESC' },
      take: limit + 1,
    });
    return { rows: rows.slice(0, limit).reverse(), more: rows.length > limit };
  }

  private async below(conversationId: string, limit: number, seq?: string) {
    const rows = await this.messages.find({
      where: { conversationId, ...(seq && { seq: MoreThan(seq) }) },
      order: { seq: 'ASC' },
      take: limit + 1,
    });
    return { rows: rows.slice(0, limit), more: rows.length > limit };
  }
}

const seqOf = (cursor: string) => decodeCursor(cursor, [/^\d{1,18}$/])[0];
