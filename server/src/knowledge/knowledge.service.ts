import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { config } from '../config';
import { chunkMarkdown } from './chunker';
import { UpsertDocumentDto } from './knowledge.dto';
import { EmbeddingService } from './embedding.service';

export interface Passage {
  title: string;
  url: string;
  heading: string;
  content: string;
}

const CANDIDATES = 20;
const MAX_PASSAGES = 6;
const MAX_PER_ARTICLE = 3;

@Injectable()
export class KnowledgeService {
  constructor(
    private readonly db: DataSource,
    private readonly embeddings: EmbeddingService,
  ) {}

  /**
   * What the job compares against to find the delta. A document that was stored while the
   * embedding model was unavailable reports no hash, so the next run uploads it again.
   */
  manifest(): Promise<{ externalId: string; contentHash: string | null }[]> {
    return this.db.query(
      `SELECT d.external_id AS "externalId",
              CASE WHEN $1 AND EXISTS (SELECT 1 FROM chunks c WHERE c.document_id = d.id AND c.embedding IS NULL)
                   THEN NULL ELSE d.content_hash END AS "contentHash"
       FROM documents d`,
      [config.embedding.enabled],
    );
  }

  async upsert(externalId: string, dto: UpsertDocumentDto) {
    const chunks = chunkMarkdown(dto.title, dto.url, dto.markdown);
    const vectors = await this.embeddings.passages(chunks.map((c) => `${c.heading}\n${c.content}`));
    const hash = createHash('sha256').update(dto.markdown).digest('hex');

    // One transaction: readers see the old chunks or the new ones, never a mix.
    return this.db.transaction(async (tx) => {
      const [doc] = await tx.query(
        `INSERT INTO documents (external_id, title, url, content_hash, markdown, source_updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (external_id) DO UPDATE SET title = $2, url = $3, content_hash = $4,
           markdown = $5, source_updated_at = $6, updated_at = now()
         RETURNING id, (xmax = 0) AS created`,
        [externalId, dto.title, dto.url, hash, dto.markdown, dto.sourceUpdatedAt ?? null],
      );
      await tx.query(`DELETE FROM chunks WHERE document_id = $1`, [doc.id]);
      await tx.query(
        `INSERT INTO chunks (document_id, ordinal, heading, content, embedding)
         SELECT $1, t.ordinal, t.heading, t.content, t.embedding::vector
         FROM unnest($2::int[], $3::text[], $4::text[], $5::text[]) AS t(ordinal, heading, content, embedding)`,
        [
          doc.id,
          chunks.map((_, i) => i),
          chunks.map((c) => c.heading),
          chunks.map((c) => c.content),
          chunks.map((_, i) => (vectors ? JSON.stringify(vectors[i]) : null)),
        ],
      );
      return { created: doc.created as boolean, chunks: chunks.length, embedded: vectors?.length ?? 0 };
    });
  }

  async remove(externalId: string) {
    await this.db.query(`DELETE FROM documents WHERE external_id = $1`, [externalId]);
  }

  async stats(): Promise<{ documents: number; chunks: number; updatedAt: Date | null }> {
    const [row] = await this.db.query(
      `SELECT (SELECT count(*)::int FROM documents) AS documents,
              (SELECT count(*)::int FROM chunks) AS chunks,
              (SELECT max(updated_at) FROM documents) AS "updatedAt"`,
    );
    return row;
  }

  /**
   * Hybrid search: meaning (vector) and exact words (full text) each rank their own candidates,
   * and reciprocal rank fusion merges the two lists without having to compare their scores.
   */
  async search(question: string): Promise<Passage[]> {
    const vector = await this.embeddings.query(question);
    const rows: Passage[] = await this.db.query(
      `WITH q AS (
         -- OR instead of AND: a full sentence rarely has all its words in one chunk.
         SELECT replace(plainto_tsquery('english', $2)::text, '&', '|')::tsquery AS words
       ), by_meaning AS (
         SELECT id, row_number() OVER (ORDER BY distance) AS rank FROM (
           SELECT id, embedding <=> $1::vector AS distance FROM chunks
           WHERE $1::text IS NOT NULL AND embedding IS NOT NULL
           ORDER BY embedding <=> $1::vector LIMIT ${CANDIDATES}
         ) v
       ), by_words AS (
         SELECT id, row_number() OVER (ORDER BY score DESC, id) AS rank FROM (
           SELECT c.id, ts_rank_cd(c.tsv, q.words, 1) AS score FROM chunks c, q
           WHERE c.tsv @@ q.words ORDER BY score DESC, c.id LIMIT ${CANDIDATES}
         ) k
       )
       SELECT d.title, d.url, c.heading, c.content
       FROM by_meaning m FULL JOIN by_words w USING (id)
       JOIN chunks c USING (id) JOIN documents d ON d.id = c.document_id
       ORDER BY coalesce(1.0 / (60 + m.rank), 0) + coalesce(1.0 / (60 + w.rank), 0) DESC, c.id`,
      [vector ? JSON.stringify(vector) : null, question],
    );

    const perArticle = new Map<string, number>();
    return rows
      .filter((row) => {
        const seen = perArticle.get(row.url) ?? 0;
        perArticle.set(row.url, seen + 1);
        return seen < MAX_PER_ARTICLE;
      })
      .slice(0, MAX_PASSAGES);
  }
}
