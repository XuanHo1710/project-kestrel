export interface Chunk {
  /** "Article title > Section > Subsection": embedded with the text so a chunk keeps its context. */
  heading: string;
  content: string;
}

/** About 300 tokens: well inside the 512-token window of multilingual-e5-small. */
const TARGET_CHARS = 1200;
const OVERLAP_CHARS = 150;

/**
 * Splits at headings first, then packs whole blocks (paragraph, list, table, code) up to the
 * target size. Only a block that is too long by itself is cut, at line ends. Neighbouring
 * chunks of one section share a short overlap.
 */
export function chunkMarkdown(title: string, url: string, markdown: string): Chunk[] {
  const chunks: Chunk[] = [];
  for (const section of splitSections(cleanForRetrieval(markdown, url))) {
    const heading = [title, ...section.path].join(' > ');
    let current = '';
    const flush = () => {
      if (current.trim()) chunks.push({ heading, content: current.trim() });
    };
    for (const block of section.blocks.flatMap(splitLongBlock)) {
      if (current && current.length + block.length + 2 > TARGET_CHARS) {
        flush();
        current = tail(current);
      }
      current += (current ? '\n\n' : '') + block;
    }
    flush();
  }
  return chunks;
}

/** Drops what only helps a human on the page and makes the remaining links absolute. */
function cleanForRetrieval(markdown: string, url: string): string {
  return markdown
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/^\s*[-*+]\s+\[[^\]]*\]\(#[^)]*\)\s*$/gm, '') // table of contents entries
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim() ? `(image: ${alt.trim()})` : ''))
    .replace(/\]\((#[^)]*|\/[^)]*)\)/g, (whole, link: string) => {
      try {
        return `](${new URL(link, url).href})`;
      } catch {
        return whole;
      }
    });
}

function splitSections(markdown: string) {
  const sections: { path: string[]; blocks: string[] }[] = [{ path: [], blocks: [] }];
  const path: { level: number; text: string }[] = [];
  let block: string[] = [];
  let fence = '';
  const endBlock = () => {
    if (block.length) sections.at(-1)!.blocks.push(block.join('\n'));
    block = [];
  };
  for (const line of markdown.split('\n')) {
    const mark = line.match(/^\s*(```|~~~)/)?.[1];
    if (mark && (!fence || fence === mark)) fence = fence ? '' : mark;
    const heading = !fence && !mark ? line.match(/^(#{1,6})\s+(.+?)\s*#*$/) : null;
    if (heading) {
      endBlock();
      const level = heading[1].length;
      while (path.length && path.at(-1)!.level >= level) path.pop();
      path.push({ level, text: heading[2].replace(/[*_`]/g, '') });
      // The article's own H1 repeats the title, which already leads every heading path.
      sections.push({ path: path.filter((p) => p.level > 1).map((p) => p.text), blocks: [] });
    } else if (!line.trim() && !fence) {
      endBlock();
    } else {
      block.push(line);
    }
  }
  endBlock();
  return sections;
}

function splitLongBlock(block: string): string[] {
  if (block.length <= TARGET_CHARS) return [block];
  const parts: string[] = [];
  let current = '';
  const pieces = block
    .split('\n')
    .flatMap((line) => (line.length > TARGET_CHARS ? (line.match(/[\s\S]{1,1200}(?:\s|$)|[\s\S]{1,1200}/g) ?? []) : [line]));
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > TARGET_CHARS) {
      parts.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + piece;
  }
  if (current) parts.push(current);
  return parts;
}

function tail(text: string): string {
  if (text.length <= OVERLAP_CHARS) return '';
  const end = text.slice(-OVERLAP_CHARS);
  const cut = end.search(/\s/);
  return cut < 0 ? '' : end.slice(cut + 1);
}
