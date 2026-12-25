import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, LessThan, Repository } from 'typeorm';
import { ApiError } from '../common/api-error';
import { config } from '../config';
import { Conversation } from '../conversations/conversation.entity';
import { KnowledgeService, Passage } from '../knowledge/knowledge.service';
import { SendMessageDto, toMessageView } from '../messages/message.dto';
import { Message } from '../messages/message.entity';
import { Generation, GenerationRegistry } from './generation.registry';
import { DemoClient } from './llm/demo.client';
import { LlmError } from './llm/llm';
import { ZaiClient } from './llm/zai.client';
import { buildPrompt, extractCitations, searchText } from './prompt';

const SAVE_EVERY_MS = 1500;
const TITLE_CHARS = 60;

@Injectable()
export class ChatService implements OnModuleInit {
  private readonly log = new Logger(ChatService.name);

  constructor(
    private readonly db: DataSource,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    private readonly registry: GenerationRegistry,
    private readonly knowledge: KnowledgeService,
    private readonly zai: ZaiClient,
    private readonly demo: DemoClient,
  ) {}

  /** Replies cut off by a restart would otherwise stay "streaming" and block their conversation. */
  async onModuleInit() {
    await this.messages.update({ status: 'streaming' }, { status: 'error', errorCode: 'interrupted' });
  }

  /**
   * Stores the question and an empty reply, then starts writing in the background. The browser
   * picks both ids, so sending the same request again returns the same rows.
   */
  async send(clientId: string, conversationId: string, dto: SendMessageDto) {
    const result = await this.db.transaction(async (tx) => {
      await tx
        .createQueryBuilder()
        .insert()
        .into(Conversation)
        .values({ id: conversationId, clientId, title: titleFrom(dto.content) })
        .orIgnore()
        .execute();
      await this.lockConversation(tx, clientId, conversationId);

      const messages = tx.getRepository(Message);
      const existing = await messages.findOneBy({ conversationId, clientMessageId: dto.clientMessageId });
      if (existing) {
        const reply = await messages.findOneByOrFail({ replyTo: existing.id });
        return { user: existing, reply, isNew: false };
      }
      await this.assertIdle(messages, conversationId);

      const user = await insert(messages, {
        conversationId,
        role: 'user',
        content: dto.content,
        clientMessageId: dto.clientMessageId,
      });
      const reply = await insert(messages, {
        conversationId,
        role: 'assistant',
        status: 'streaming',
        replyTo: user.id,
      });
      await tx.update(Conversation, conversationId, { updatedAt: () => 'now()' });
      return { user, reply, isNew: true };
    });
    if (result.isNew) this.start(result.user, result.reply);
    return result;
  }

  /** Writes the last reply again, after an error, a stop, or because the reader wants another one. */
  async retry(clientId: string, replyId: string) {
    const { user, reply } = await this.db.transaction(async (tx) => {
      const messages = tx.getRepository(Message);
      const found = await messages.findOneBy({ id: replyId, role: 'assistant' });
      if (!found) throw new ApiError(404, 'not_found', 'Message not found');
      await this.lockConversation(tx, clientId, found.conversationId);
      await this.assertIdle(messages, found.conversationId);
      const last = await messages.findOneOrFail({
        where: { conversationId: found.conversationId },
        order: { seq: 'DESC' },
      });
      if (last.id !== replyId) throw new ApiError(409, 'not_last', 'Only the last reply can be rewritten');

      const reset = { content: '', status: 'streaming' as const, errorCode: null, citations: [] };
      await messages.update(replyId, reset);
      const user = await messages.findOneByOrFail({ id: found.replyTo! });
      return { user, reply: { ...last, ...reset } };
    });
    this.start(user, reply);
    return { user, reply };
  }

  async getOwned(clientId: string, messageId: string): Promise<Message> {
    const message = await this.messages
      .createQueryBuilder('m')
      .innerJoin(Conversation, 'c', 'c.id = m.conversation_id AND c.client_id = :clientId', { clientId })
      .where('m.id = :messageId', { messageId })
      .getOne();
    if (!message) throw new ApiError(404, 'not_found', 'Message not found');
    return message;
  }

  reload(messageId: string) {
    return this.messages.findOneBy({ id: messageId });
  }

  private start(user: Message, reply: Message) {
    const generation = new Generation(reply.id, reply.conversationId);
    this.registry.add(generation);
    void this.write(generation, user, reply);
  }

  private async write(generation: Generation, user: Message, reply: Message) {
    const { signal } = generation.abort;
    let passages: Passage[] = [];
    let status: Message['status'] = 'done';
    let errorCode: string | null = null;
    let savedAt = Date.now();

    try {
      const history = await this.messages.find({
        where: {
          conversationId: user.conversationId,
          seq: LessThan(user.seq),
          status: In(['done', 'stopped']),
        },
        order: { seq: 'DESC' },
        take: 6,
      });
      history.reverse();
      passages = await this.knowledge.search(searchText(history, user.content));
      signal.throwIfAborted();
      generation.emit({ event: 'phase', data: { phase: 'writing' } });

      const stream = config.llm.apiKey
        ? this.zai.stream(buildPrompt(passages, history, user.content), signal)
        : this.demo.stream(passages, signal);
      for await (const text of stream) {
        generation.emit({ event: 'delta', data: { text } });
        if (Date.now() - savedAt > SAVE_EVERY_MS) {
          savedAt = Date.now();
          await this.messages.update(reply.id, { content: generation.content });
        }
      }
    } catch (error) {
      if (signal.aborted) {
        status = 'stopped';
      } else {
        status = 'error';
        errorCode = error instanceof LlmError ? error.code : 'internal';
        this.log.error(`Reply ${reply.id} failed: ${(error as Error).stack ?? error}`);
      }
    }

    const final = {
      content: generation.content.trim(),
      status,
      errorCode,
      citations: extractCitations(generation.content, passages),
    };
    try {
      await this.messages.update(reply.id, final);
    } catch (error) {
      this.log.error(`Could not save reply ${reply.id}: ${error}`);
    }
    // Saved first, removed second: someone attaching right now finds the reply in one of the two.
    this.registry.delete(reply.id);
    generation.emit({ event: 'end', data: { message: toMessageView({ ...reply, ...final }) } });
  }

  private async lockConversation(tx: EntityManager, clientId: string, id: string) {
    const conversation = await tx.findOne(Conversation, {
      where: { id, clientId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!conversation) throw new ApiError(404, 'not_found', 'Conversation not found');
  }

  private async assertIdle(messages: Repository<Message>, conversationId: string) {
    if (await messages.existsBy({ conversationId, status: 'streaming' })) {
      throw new ApiError(409, 'busy', 'A reply is still being written in this conversation');
    }
  }
}

/** Reads the row back because `seq` and `created_at` are set by the database. */
async function insert(messages: Repository<Message>, values: Partial<Message>): Promise<Message> {
  const { identifiers } = await messages.insert(values);
  return messages.findOneByOrFail({ id: identifiers[0].id });
}

function titleFrom(content: string) {
  const line = content.replace(/\s+/g, ' ');
  return line.length <= TITLE_CHARS ? line : `${line.slice(0, TITLE_CHARS).replace(/\s+\S*$/, '')}…`;
}
