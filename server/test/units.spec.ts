import { decodeCursor, encodeCursor } from '../src/common/cursor';
import { readSseData } from '../src/chat/llm/sse-parser';
import { extractCitations, searchText } from '../src/chat/prompt';
import { chunkMarkdown } from '../src/knowledge/chunker';
import { Message } from '../src/messages/message.entity';

const URL_A = 'https://help.test/hc/en-us/articles/1-A';

describe('chunkMarkdown', () => {
  it('keeps the heading path, drops the table of contents, makes links absolute', () => {
    const md = `---\ntitle: "A"\nurl: ${URL_A}\n---\n\n# A\n\n- [Setup](#setup)\n\nIntro.\n\n## Setup\n\nSee [B](/hc/en-us/articles/2-B).\n\n### Linux\n\nRun it.\n\n## Other\n\nEnd.\n`;
    expect(chunkMarkdown('A', URL_A, md)).toEqual([
      { heading: 'A', content: 'Intro.' },
      { heading: 'A > Setup', content: 'See [B](https://help.test/hc/en-us/articles/2-B).' },
      { heading: 'A > Setup > Linux', content: 'Run it.' },
      { heading: 'A > Other', content: 'End.' },
    ]);
  });

  it('does not take a comment inside a code block for a heading', () => {
    const chunks = chunkMarkdown('A', URL_A, '```sh\n# not a heading\n\nls\n```');
    expect(chunks).toEqual([{ heading: 'A', content: '```sh\n# not a heading\n\nls\n```' }]);
  });

  it('bounds the size of every chunk and loses no text', () => {
    const words = Array.from({ length: 900 }, (_, i) => `word${i}`);
    const paragraphs = [words.slice(0, 600).join(' '), words.slice(600, 750).join(' '), words.slice(750).join(' ')];
    const chunks = chunkMarkdown('A', URL_A, paragraphs.join('\n\n'));
    expect(Math.max(...chunks.map((c) => c.content.length))).toBeLessThanOrEqual(1400);
    const all = chunks.map((c) => c.content).join(' ');
    for (const word of words) expect(all).toMatch(new RegExp(`\\b${word}\\b`));
  });
});

describe('readSseData', () => {
  it('survives any split of the bytes, including inside a Vietnamese letter', async () => {
    const text = ': ping\n\ndata: {"t":"Màn hình đã bật"}\r\n\r\ndata: a\ndata: b\n\ndata: [DONE]';
    const bytes = new TextEncoder().encode(text);
    for (const size of [1, 2, 3, 7, 1000]) {
      const pieces = (async function* () {
        for (let i = 0; i < bytes.length; i += size) yield bytes.slice(i, i + size);
      })();
      const got: string[] = [];
      for await (const data of readSseData(pieces)) got.push(data);
      expect(got).toEqual(['{"t":"Màn hình đã bật"}', 'a\nb', '[DONE]']);
    }
  });
});

describe('citations', () => {
  const passages = ['1-A', '2-B', '3-C', '4-D'].map((slug) => ({
    title: slug,
    url: `https://help.test/${slug}`,
    heading: '',
    content: '',
  }));

  it('keeps retrieved URLs only, once each, three at most', () => {
    const answer = [
      'Text https://help.test/4-D',
      'Article URL: https://help.test/1-A',
      '- **Article URL:** [x](https://help.test/2-B).',
      'Article URL: https://help.test/1-A',
      'Article URL: https://made.up/9-Z',
      'Article URL: https://help.test/3-C',
      'Article URL: https://help.test/4-D',
    ].join('\n');
    expect(extractCitations(answer, passages).map((c) => c.title)).toEqual(['1-A', '2-B', '3-C']);
  });
});

it('searches a short follow-up together with the previous question', () => {
  const history = [{ role: 'user', content: 'How do I pair a screen?' }] as Message[];
  expect(searchText(history, 'And on Android?')).toBe('How do I pair a screen?\nAnd on Android?');
  expect(searchText([], 'And on Android?')).toBe('And on Android?');
});

it('rejects cursors it did not make', () => {
  expect(decodeCursor(encodeCursor('42'), [/^\d+$/])).toEqual(['42']);
  for (const bad of ['', 'zzz', encodeCursor("1' OR 1=1"), encodeCursor('1', '2')]) {
    expect(() => decodeCursor(bad, [/^\d+$/])).toThrow('Malformed cursor');
  }
});
