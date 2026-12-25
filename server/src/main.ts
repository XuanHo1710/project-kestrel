import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { config } from './config';
import { setup } from './setup';

async function bootstrap() {
  // Open event streams would otherwise hold up a restart until the last reply is written.
  const options = { forceCloseConnections: true };
  const app = setup(await NestFactory.create<NestExpressApplication>(AppModule, options));
  app.enableShutdownHooks();
  await app.listen(config.port);
  const log = new Logger('Bootstrap');
  log.log(`Listening on :${config.port}`);
  if (!config.llm.apiKey) log.warn('ZAI_API_KEY is empty: running in demo mode, without an LLM');
  if (!config.ingestApiKey) log.warn('INGEST_API_KEY is empty: document uploads are refused');
}
void bootstrap();
