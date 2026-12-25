import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { config } from './config';

/** Shared by main.ts and the e2e tests, so both run the same app. */
export function setup(app: NestExpressApplication) {
  app.setGlobalPrefix('api');
  app.set('trust proxy', 1); // the real client IP, behind nginx
  app.use(helmet());
  app.useBodyParser('json', { limit: '3mb' });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  if (config.corsOrigin) app.enableCors({ origin: config.corsOrigin.split(',') });
  return app;
}
