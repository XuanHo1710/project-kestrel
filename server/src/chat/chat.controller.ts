import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ClientId } from '../common/client-id.decorator';
import { SendMessageDto, toMessageView } from '../messages/message.dto';
import { Message } from '../messages/message.entity';
import { ChatService } from './chat.service';
import { GenerationRegistry } from './generation.registry';

const HEARTBEAT_MS = 15_000;
const PER_MINUTE = { default: { limit: 20, ttl: 60_000 } };

/**
 * Streams with POST + text/event-stream rather than EventSource, which can only GET.
 * Events: ack, then snapshot, phase, delta… and finally end.
 */
@Controller()
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly registry: GenerationRegistry,
  ) {}

  @Post('conversations/:id/messages')
  @Throttle(PER_MINUTE)
  async send(
    @ClientId() clientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
    @Res() res: Response,
  ) {
    const { user, reply } = await this.chat.send(clientId, id, dto);
    await this.stream(res, reply, { user: toMessageView(user), reply: toMessageView(reply) });
  }

  @Post('messages/:id/retry')
  @Throttle(PER_MINUTE)
  async retry(@ClientId() clientId: string, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { user, reply } = await this.chat.retry(clientId, id);
    await this.stream(res, reply, { user: toMessageView(user), reply: toMessageView(reply) });
  }

  /** Attach to a reply in progress, after a reload or a dropped connection. */
  @Get('messages/:id/stream')
  @SkipThrottle()
  async resume(@ClientId() clientId: string, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    await this.stream(res, await this.chat.getOwned(clientId, id));
  }

  @Post('messages/:id/stop')
  @HttpCode(204)
  async stop(@ClientId() clientId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.chat.getOwned(clientId, id);
    this.registry.get(id)?.abort.abort();
  }

  private async stream(res: Response, reply: Message, ack?: object) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx would otherwise hold the words back
    });
    const send = (event: string, data: unknown) =>
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    if (ack) send('ack', ack);
    const generation = this.registry.get(reply.id);
    if (!generation) {
      // Finished in the meantime: the stored row is the final word.
      const stored = await this.chat.reload(reply.id);
      if (stored) send('end', { message: toMessageView(stored) });
      res.end();
      return;
    }

    // Snapshot and subscribe run in the same tick, so no word is lost or sent twice.
    send('snapshot', { text: generation.content, phase: generation.phase });
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
    const unsubscribe = generation.subscribe(({ event, data }) => {
      send(event, data);
      if (event === 'end') res.end();
    });
    // The reader leaving does not stop the reply; only POST /stop does.
    res.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  }
}
