/**
 * Reads an untrusted request body with a size cap, for every route that takes
 * one (a room's TV adopt in server/room.ts, the usage beacon in
 * server/usage.ts). Plain TS so tests can drive it.
 */

/** The body as text, or null if it is longer than `maxBytes` — read as a
 *  stream so an oversized body is never held whole in memory. A missing or
 *  lying `Content-Length` is why the stream is still counted. */
export async function readCappedText(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("Content-Length")) > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
