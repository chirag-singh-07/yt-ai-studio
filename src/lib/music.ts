import { readdir } from "node:fs/promises";
import path from "node:path";

const audioTypes = new Map([
  [".mp3", "audio/mpeg"], [".wav", "audio/wav"], [".m4a", "audio/mp4"],
  [".aac", "audio/aac"], [".ogg", "audio/ogg"], [".opus", "audio/ogg"],
  [".flac", "audio/flac"],
]);

export async function listMusic() {
  const directory = path.resolve(process.cwd(), process.env.MUSIC_DIRECTORY ?? "./assets/music");
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return entries.filter((entry) => entry.isFile())
    .flatMap(({ name }) => {
      const extension = path.extname(name).toLowerCase();
      const type = audioTypes.get(extension);
      return type ? [{ name, filename: path.join(directory, name), extension, type }] : [];
    })
    .sort((left, right) => left.name.localeCompare(right.name, "en", { numeric: true }));
}
