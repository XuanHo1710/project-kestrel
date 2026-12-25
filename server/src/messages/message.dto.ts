import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { encodeCursor } from '../common/cursor';
import { Message } from './message.entity';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 20;
  /** Page above this message. */
  @IsOptional() @IsString() before?: string;
  /** Page below this message. */
  @IsOptional() @IsString() after?: string;
  /** Window centred on this message id. */
  @IsOptional() @IsUUID() around?: string;
  /** "start" opens the very first page; the default is the latest one. */
  @IsOptional() @IsIn(['start']) from?: 'start';
}

export class SearchQuery {
  @Transform(trim) @IsString() @Length(2, 100) q: string;
}

export class SendMessageDto {
  @IsUUID() clientMessageId: string;
  @Transform(trim) @IsString() @Length(1, 2000) content: string;
}

export const toMessageView = (m: Message) => ({
  id: m.id,
  role: m.role,
  content: m.content,
  status: m.status,
  errorCode: m.errorCode,
  citations: m.citations,
  clientMessageId: m.clientMessageId,
  createdAt: m.createdAt,
  cursor: encodeCursor(m.seq),
});
export type MessageView = ReturnType<typeof toMessageView>;
