/** Yields the `data:` payload of each event, however the network cuts the bytes. */
export async function* readSseData(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];
  const lines = function* (final: boolean) {
    let end: number;
    while ((end = buffer.indexOf('\n')) >= 0) {
      yield buffer.slice(0, end).replace(/\r$/, '');
      buffer = buffer.slice(end + 1);
    }
    if (final && buffer) yield buffer;
  };
  const events = function* (final: boolean) {
    for (const line of lines(final)) {
      if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      else if (!line && data.length) {
        yield data.join('\n');
        data = [];
      }
    }
    if (final && data.length) yield data.join('\n');
  };
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    yield* events(false);
  }
  buffer += decoder.decode();
  yield* events(true);
}
