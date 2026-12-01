export async function sameBlob(stored?: Blob, submitted?: Blob) {
  if (!stored || !submitted) return stored === submitted;
  if (stored.type !== submitted.type || stored.size !== submitted.size) return false;
  const [first, second] = await Promise.all([stored.arrayBuffer(), submitted.arrayBuffer()]);
  const other = new Uint8Array(second);
  return new Uint8Array(first).every((value, index) => value === other[index]);
}
