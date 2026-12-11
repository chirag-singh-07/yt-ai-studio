import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import { listMusic } from "@/lib/music";

export async function GET(request: Request, context: { params: Promise<{ track: string }> }) {
  const { track } = await context.params;
  const music = (await listMusic()).find(({ name }) => name === track);
  if (!music) return new Response(null, { status: 404 });

  const file = await open(music.filename, "r").catch(() => null);
  if (!file) return new Response(null, { status: 404 });
  try {
    const { size } = await file.stat();
    const headers = new Headers({
      "Accept-Ranges": "bytes", "Content-Type": music.type, "Cache-Control": "private, no-store",
    });
    const range = request.headers.get("range");
    let start = 0;
    let end = size - 1;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match?.[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else if (match?.[2]) {
        start = Math.max(0, size - Number(match[2]));
      } else {
        start = size;
      }
      if (start >= size || end < start) {
        headers.set("Content-Range", `bytes */${size}`);
        await file.close();
        return new Response(null, { status: 416, headers });
      }
      headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    if (!size) {
      await file.close();
      return new Response(null, { headers });
    }
    headers.set("Content-Length", String(end - start + 1));
    const stream = file.createReadStream({ start, end, autoClose: true });
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: range ? 206 : 200, headers });
  } catch {
    await file.close().catch(() => {});
    return new Response(null, { status: 503 });
  }
}
