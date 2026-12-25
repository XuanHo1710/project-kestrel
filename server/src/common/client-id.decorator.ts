import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from './api-error';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The demo has no login: a random UUID kept in the browser owns its conversations. */
export const ClientId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const id = ctx.switchToHttp().getRequest<Request>().header('x-client-id') ?? '';
  if (!UUID.test(id)) throw new ApiError(400, 'bad_client', 'X-Client-Id must be a UUID');
  return id.toLowerCase();
});
