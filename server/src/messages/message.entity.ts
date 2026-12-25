import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error';
export interface Citation {
  title: string;
  url: string;
}

@Entity('messages')
export class Message {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** bigint, so the driver returns a string. Assigned by the database. */
  @Column({ type: 'bigint', insert: false, update: false }) seq: string;
  @Column({ name: 'conversation_id', type: 'uuid' }) conversationId: string;
  @Column('text') role: 'user' | 'assistant';
  @Column({ type: 'text', default: '' }) content: string;
  @Column({ type: 'text', default: 'done' }) status: MessageStatus;
  @Column({ name: 'error_code', type: 'text', nullable: true }) errorCode: string | null;
  @Column({ type: 'jsonb', default: [] }) citations: Citation[];
  @Column({ name: 'client_message_id', type: 'uuid', nullable: true }) clientMessageId: string | null;
  @Column({ name: 'reply_to', type: 'uuid', nullable: true }) replyTo: string | null;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' }) createdAt: Date;
}
