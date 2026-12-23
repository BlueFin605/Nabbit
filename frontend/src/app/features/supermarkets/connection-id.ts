type Bytes = Uint8Array<ArrayBuffer>;

/** A new random id (16 bytes as hex) each time a token is stored (PD9). Uses `getRandomValues`, not `randomUUID`. */
export function newConnectionId(fill: (bytes: Bytes) => Bytes = (b) => crypto.getRandomValues(b)): string {
  const bytes = fill(new Uint8Array(new ArrayBuffer(16)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
