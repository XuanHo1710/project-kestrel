/** localStorage throws in private windows and when full. Nothing kept here is worth a crash. */
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`kestrel.${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value) localStorage.setItem(`kestrel.${key}`, value);
      else localStorage.removeItem(`kestrel.${key}`);
    } catch {
      // Ignored on purpose.
    }
  },
};

/** crypto.randomUUID is missing on plain http (testing on a phone over the LAN). */
export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
