import { listMusic } from "@/lib/music";

export async function GET() {
  try {
    const music = await listMusic();
    return Response.json({ tracks: music.map(({ name }) => name) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The music folder could not be read." }, { status: 503 });
  }
}
