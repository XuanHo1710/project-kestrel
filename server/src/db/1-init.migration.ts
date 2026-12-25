import { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1766400000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE EXTENSION IF NOT EXISTS vector`);
    await q.query(`CREATE EXTENSION IF NOT EXISTS unaccent`);

    await q.query(`
      CREATE TABLE conversations (
        id uuid PRIMARY KEY,
        client_id uuid NOT NULL,
        title text NOT NULL,
        created_at timestamptz(3) NOT NULL DEFAULT now(),
        updated_at timestamptz(3) NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX conversations_client_idx ON conversations (client_id, updated_at DESC, id DESC)`,
    );

    // "seq" is the pagination key. created_at is not usable: a question and its reply are
    // inserted in one transaction and share the same timestamp.
    await q.query(`
      CREATE TABLE messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
        conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('user', 'assistant')),
        content text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'done' CHECK (status IN ('streaming', 'done', 'stopped', 'error')),
        error_code text,
        citations jsonb NOT NULL DEFAULT '[]',
        client_message_id uuid,
        reply_to uuid REFERENCES messages(id) ON DELETE CASCADE,
        created_at timestamptz(3) NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX messages_page_idx ON messages (conversation_id, seq)`);
    // Sending the same message twice (retry after a dropped connection) must not duplicate it.
    await q.query(
      `CREATE UNIQUE INDEX messages_idempotency_idx ON messages (conversation_id, client_message_id)`,
    );
    // At most one reply is being written per conversation, even with two tabs open.
    await q.query(
      `CREATE UNIQUE INDEX messages_one_stream_idx ON messages (conversation_id) WHERE status = 'streaming'`,
    );

    await q.query(`
      CREATE TABLE documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        external_id text NOT NULL UNIQUE,
        title text NOT NULL,
        url text NOT NULL,
        content_hash text NOT NULL,
        markdown text NOT NULL,
        source_updated_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE chunks (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        ordinal int NOT NULL,
        heading text NOT NULL,
        content text NOT NULL,
        embedding vector(384),
        tsv tsvector GENERATED ALWAYS AS (
          setweight(to_tsvector('english', heading), 'A') || to_tsvector('english', content)
        ) STORED
      )`);
    await q.query(`CREATE INDEX chunks_document_idx ON chunks (document_id)`);
    await q.query(`CREATE INDEX chunks_tsv_idx ON chunks USING gin (tsv)`);
    await q.query(
      `CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops)`,
    );
  }

  async down(q: QueryRunner) {
    await q.query(`DROP TABLE chunks, documents, messages, conversations`);
  }
}
