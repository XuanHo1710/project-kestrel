import { ApiError } from './api-error';

/**
 * Cursors are opaque to the client. They wrap the sort key of one row, so a page is
 * "rows before/after this key" and stays correct while new rows are being inserted.
 */
export const encodeCursor = (...key: string[]) =>
  Buffer.from(JSON.stringify(key)).toString('base64url');

export function decodeCursor(cursor: string, patterns: RegExp[]): string[] {
  try {
    const key = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(key) &&
      key.length === patterns.length &&
      key.every((part, i) => typeof part === 'string' && patterns[i].test(part))
    ) {
      return key;
    }
  } catch {
    // Falls through to the error below.
  }
  throw new ApiError(400, 'bad_cursor', 'Malformed cursor');
}
