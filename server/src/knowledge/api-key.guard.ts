import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { ApiError } from '../common/api-error';
import { config } from '../config';

const digest = (text: string) => createHash('sha256').update(text).digest();

@Injectable()
export class ApiKeyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (!config.ingestApiKey) throw new ApiError(503, 'ingest_disabled', 'INGEST_API_KEY is not set on the server');
    const sent = ctx.switchToHttp().getRequest<Request>().header('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    if (!timingSafeEqual(digest(sent), digest(config.ingestApiKey))) {
      throw new ApiError(401, 'bad_api_key', 'Wrong or missing API key');
    }
    return true;
  }
}
