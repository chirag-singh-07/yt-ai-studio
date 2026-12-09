import { getPrisma } from "@/lib/prisma";
import {
  markExistingTopicDuplicates,
  MAX_TOPIC_IMPORT_FILE_BYTES,
  parseTopicFile,
  safeImportFileName,
  TopicImportError,
  validateTopicRows,
} from "@/lib/topic-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "Upload a valid form-data file." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Choose a topic file to preview." }, { status: 400 });
  }
  if (file.size > MAX_TOPIC_IMPORT_FILE_BYTES) {
    return Response.json({ error: "Import files must be 5 MB or smaller." }, { status: 400 });
  }

  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  let parsed: Awaited<ReturnType<typeof parseTopicFile>>;
  try {
    parsed = await parseTopicFile(file.name, Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof TopicImportError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    console.error("Topic import file parsing failed.", error);
    return Response.json({ error: "The topic file could not be read." }, { status: 400 });
  }
  if (parsed.rows.length === 0) {
    return Response.json({ error: "The file does not contain any topic rows." }, { status: 400 });
  }

  try {
    const validated = validateTopicRows(parsed.rows);
    const existing = await prisma.topic.findMany({ select: { title: true } });
    const rows = markExistingTopicDuplicates(validated, existing.map((topic) => topic.title));
    const readyCount = rows.filter((row) => row.status === "READY").length;
    return Response.json({
      fileName: safeImportFileName(file.name),
      format: parsed.format,
      totalRows: rows.length,
      readyCount,
      skippedCount: rows.length - readyCount,
      rows: rows.map(({ candidate: _candidate, ...row }) => row),
    });
  } catch (error) {
    console.error("Topic import preview lookup failed.", error);
    return Response.json({ error: "The Topic Library could not be checked for duplicates." }, { status: 503 });
  }
}
