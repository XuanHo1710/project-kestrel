const CITATION_LINE = /^[ \t]*(?:[-*•][ \t]+)?\**Article URL\b.*$\n?/gim;
const LABEL = 'article url';

/** The "Article URL:" lines are shown as links under the reply, so take them out of the text. */
export function answerText(content: string, streaming: boolean): string {
  let text = content.replace(CITATION_LINE, '');
  if (streaming) {
    // Hide the start of such a line too, or "Articl" would flash before it is recognised.
    const lastLine = text.slice(text.lastIndexOf('\n') + 1);
    const start = lastLine.replace(/^[ \t]*(?:[-*•][ \t]+)?\**/, '').toLowerCase();
    if (start.length >= 3 && LABEL.startsWith(start)) text = text.slice(0, text.length - lastLine.length);
  }
  return text.trimEnd();
}
