import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { ChatController } from './chat/chat.controller';
import { ChatService } from './chat/chat.service';
import { GenerationRegistry } from './chat/generation.registry';
import { DemoClient } from './chat/llm/demo.client';
import { ZaiClient } from './chat/llm/zai.client';
import { config } from './config';
import { Conversation } from './conversations/conversation.entity';
import { ConversationsController } from './conversations/conversations.controller';
import { ConversationsService } from './conversations/conversations.service';
import { Init1766400000000 } from './db/1-init.migration';
import { EmbeddingService } from './knowledge/embedding.service';
import { KnowledgeController } from './knowledge/knowledge.controller';
import { KnowledgeService } from './knowledge/knowledge.service';
import { Message } from './messages/message.entity';
import { MessagesService } from './messages/messages.service';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'postgres',
        url: config.databaseUrl,
        entities: [Conversation, Message],
        migrations: [Init1766400000000],
        migrationsRun: true,
      }),
    }),
    TypeOrmModule.forFeature([Conversation, Message]),
    ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }]),
  ],
  controllers: [AppController, ConversationsController, ChatController, KnowledgeController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    ConversationsService,
    MessagesService,
    ChatService,
    GenerationRegistry,
    KnowledgeService,
    EmbeddingService,
    ZaiClient,
    DemoClient,
  ],
})
export class AppModule {}
