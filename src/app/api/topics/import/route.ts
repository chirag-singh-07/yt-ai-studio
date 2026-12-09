import { Prisma } from "@prisma/client";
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
    return Response.json({ error: "Choose a topic file to import." }, { status: 400 });
  }
  if (formData.get("confirmed") !== "true") {
    return Response.json({ error: "Preview the file and confirm the import before saving topics." }, { status: 400 });
  }
  if (file.size > MAX_TOPIC_IMPORT_FILE_BYTES) {
    return Response.json({ error: "Import files must be 5 MB or smaller." }, { status: 400 });
  }

  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  try {
    const parsed = await parseTopicFile(file.name, Buffer.from(await file.arrayBuffer()));
    if (parsed.rows.length === 0) {
      return Response.json({ error: "The file does not contain any topic rows." }, { status: 400 });
    }

    const validated = validateTopicRows(parsed.rows);
    const existing = await prisma.topic.findMany({ select: { title: true } });
    const rows = markExistingTopicDuplicates(validated, existing.map((topic) => topic.title));
    const candidates = rows.flatMap((row) => row.candidate ? [row.candidate] : []);
    if (candidates.length === 0) {
      return Response.json(
        { error: "There are no new valid topics to import. Review the skipped rows or choose another file." },
        { status: 409 },
      );
    }

    const fileName = safeImportFileName(file.name);
    const batch = await prisma.$transaction(
      async (transaction) => {
        const createdBatch = await transaction.topicImportBatch.create({
          data: {
            fileName,
            format: parsed.format,
            rowCount: rows.length,
          },
        });
        const inserted = await transaction.topic.createMany({
          data: candidates.map((candidate) => ({
            title: candidate.topic,
            category: candidate.category,
            priority: candidate.priority,
            fingerprint: candidate.fingerprint,
            importBatchId: createdBatch.id,
            importPosition: candidate.rowNumber,
          })),
          skipDuplicates: true,
        });
        return transaction.topicImportBatch.update({
          where: { id: createdBatch.id },
          data: {
            importedCount: inserted.count,
            skippedCount: rows.length - inserted.count,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return Response.json({
      batch,
      importedCount: batch.importedCount,
      skippedCount: batch.skippedCount,
      duplicateCount: rows.filter((row) => row.status === "DUPLICATE").length,
      invalidCount: rows.filter((row) => row.status === "INVALID").length,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof TopicImportError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json(
        { error: "The library changed while importing. Please preview the file again." },
        { status: 409 },
      );
    }
    console.error("Topic import failed.", error);
    return Response.json({ error: "The topic file could not be imported." }, { status: 503 });
  }
}
