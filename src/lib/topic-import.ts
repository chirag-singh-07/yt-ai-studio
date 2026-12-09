import { createHash } from "node:crypto";
import ExcelJS from "exceljs";

export const MAX_TOPIC_IMPORT_ROWS = 1000;
export const MAX_TOPIC_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TOPIC_TITLE_LENGTH = 300;
export const MAX_TOPIC_CATEGORY_LENGTH = 80;

export type TopicImportFormat = "CSV" | "XLSX" | "TXT" | "JSON";
export type TopicPriorityValue = "LOW" | "MEDIUM" | "HIGH";
export type TopicImportRowStatus = "READY" | "DUPLICATE" | "INVALID";

export interface ParsedTopicRow {
  rowNumber: number;
  topic: unknown;
  category?: unknown;
  priority?: unknown;
}

export interface ValidTopicRow {
  rowNumber: number;
  topic: string;
  category: string;
  priority: TopicPriorityValue;
  fingerprint: string;
}

export interface TopicImportPreviewRow {
  rowNumber: number;
  topic: string;
  category: string;
  priority: string;
  status: TopicImportRowStatus;
  reason?: string;
  candidate?: ValidTopicRow;
}

export class TopicImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TopicImportError";
  }
}

export function normalizeTopic(topic: string) {
  return topic
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/\p{P}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function topicFingerprint(topic: string) {
  return createHash("sha256").update(normalizeTopic(topic)).digest("hex");
}

function cellText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (value instanceof Date) return value.toISOString();
  return "";
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");

  const pushRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = "";
    if (rows.length > MAX_TOPIC_IMPORT_ROWS + 1) {
      throw new TopicImportError(`Files may contain at most ${MAX_TOPIC_IMPORT_ROWS} topics.`);
    }
  };

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      pushRow();
    } else {
      cell += character;
    }
  }

  if (quoted) throw new TopicImportError("The CSV file contains an unclosed quoted field.");
  if (cell.length > 0 || row.length > 0) pushRow();
  return rows;
}

function rowsFromMatrix(matrix: string[][]): ParsedTopicRow[] {
  const first = matrix[0]?.map((value) => value.toLocaleLowerCase("en").trim()) ?? [];
  const hasHeader = first.some((value) => ["topic", "title"].includes(value));
  const headers = hasHeader ? first : [];
  const topicHeaderIndex = headers.indexOf("topic");
  const topicIndex = hasHeader
    ? topicHeaderIndex >= 0 ? topicHeaderIndex : headers.indexOf("title")
    : 0;
  const categoryIndex = hasHeader ? headers.indexOf("category") : 1;
  const priorityIndex = hasHeader ? headers.indexOf("priority") : 2;
  const data = hasHeader ? matrix.slice(1) : matrix;

  return data.map((row, index) => ({
    rowNumber: index + (hasHeader ? 2 : 1),
    topic: row[topicIndex] ?? "",
    category: categoryIndex >= 0 ? row[categoryIndex] : undefined,
    priority: priorityIndex >= 0 ? row[priorityIndex] : undefined,
  }));
}

function validateRowLimit(rows: ParsedTopicRow[]) {
  if (rows.length > MAX_TOPIC_IMPORT_ROWS) {
    throw new TopicImportError(`Files may contain at most ${MAX_TOPIC_IMPORT_ROWS} topics.`);
  }
  return rows;
}

function rowsFromJson(value: unknown): ParsedTopicRow[] {
  const source = Array.isArray(value)
    ? value
    : typeof value === "object" && value !== null && "topics" in value && Array.isArray(value.topics)
      ? value.topics
      : null;
  if (!source) throw new TopicImportError("JSON must contain an array of topics.");
  if (source.length > MAX_TOPIC_IMPORT_ROWS) {
    throw new TopicImportError(`Files may contain at most ${MAX_TOPIC_IMPORT_ROWS} topics.`);
  }

  return source.map((item, index) => {
    if (typeof item === "string" || typeof item === "number") {
      return { rowNumber: index + 1, topic: item };
    }
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return { rowNumber: index + 1, topic: "" };
    }

    const fields = Object.fromEntries(
      Object.entries(item).map(([key, fieldValue]) => [key.toLocaleLowerCase("en"), fieldValue]),
    );
    return {
      rowNumber: index + 1,
      topic: fields.topic ?? fields.title ?? "",
      category: fields.category,
      priority: fields.priority,
    };
  });
}

async function rowsFromXlsx(buffer: Buffer): Promise<ParsedTopicRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    const arrayBuffer = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(arrayBuffer).set(buffer);
    await workbook.xlsx.load(arrayBuffer);
  } catch {
    throw new TopicImportError("The Excel file is invalid or could not be read.");
  }
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new TopicImportError("The Excel file does not contain a worksheet.");
  if (worksheet.rowCount > MAX_TOPIC_IMPORT_ROWS + 1) {
    throw new TopicImportError(`Files may contain at most ${MAX_TOPIC_IMPORT_ROWS} topics.`);
  }

  const matrix: string[][] = [];
  worksheet.eachRow({ includeEmpty: false }, (row: { getCell(index: number): { text: string } }) => {
    const width = Math.min(worksheet.columnCount, 20);
    matrix.push(Array.from({ length: width }, (_, index) => row.getCell(index + 1).text.trim()));
  });
  return validateRowLimit(rowsFromMatrix(matrix));
}

export async function parseTopicFile(
  fileName: string,
  buffer: Buffer,
): Promise<{ format: TopicImportFormat; rows: ParsedTopicRow[] }> {
  if (buffer.byteLength === 0) throw new TopicImportError("The selected file is empty.");
  if (buffer.byteLength > MAX_TOPIC_IMPORT_FILE_BYTES) {
    throw new TopicImportError("Import files must be 5 MB or smaller.");
  }

  const extension = fileName.toLocaleLowerCase("en").split(".").pop();
  const text = () => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
    } catch {
      throw new TopicImportError("The file must use UTF-8 text encoding.");
    }
  };

  if (extension === "csv") return { format: "CSV", rows: validateRowLimit(rowsFromMatrix(parseCsv(text()))) };
  if (extension === "txt") {
    const lines = text().split(/\r?\n/).filter((line) => line.trim());
    if (lines.length > MAX_TOPIC_IMPORT_ROWS) {
      throw new TopicImportError(`Files may contain at most ${MAX_TOPIC_IMPORT_ROWS} topics.`);
    }
    return {
      format: "TXT",
      rows: lines.map((topic, index) => ({ rowNumber: index + 1, topic: topic.trim() })),
    };
  }
  if (extension === "json") {
    let value: unknown;
    try {
      value = JSON.parse(text());
    } catch {
      throw new TopicImportError("The JSON file is not valid JSON.");
    }
    return { format: "JSON", rows: rowsFromJson(value) };
  }
  if (extension === "xlsx") return { format: "XLSX", rows: await rowsFromXlsx(buffer) };
  throw new TopicImportError("Choose a CSV, XLSX, TXT, or JSON file.");
}

export function validateTopicRows(rows: ParsedTopicRow[]): TopicImportPreviewRow[] {
  const seen = new Set<string>();

  return rows.map((row) => {
    const topic = cellText(row.topic);
    const category = cellText(row.category) || "Uncategorized";
    const priorityText = cellText(row.priority).toLocaleLowerCase("en");
    const priority: TopicPriorityValue = priorityText === "high"
      ? "HIGH"
      : priorityText === "low"
        ? "LOW"
        : "MEDIUM";
    let reason: string | undefined;

    if (!topic) reason = "Topic is empty.";
    else if (topic.length > MAX_TOPIC_TITLE_LENGTH) {
      reason = `Topic must be ${MAX_TOPIC_TITLE_LENGTH} characters or fewer.`;
    } else if (category.length > MAX_TOPIC_CATEGORY_LENGTH) {
      reason = `Category must be ${MAX_TOPIC_CATEGORY_LENGTH} characters or fewer.`;
    } else if (priorityText && !["high", "medium", "low"].includes(priorityText)) {
      reason = "Priority must be High, Medium, or Low.";
    }

    if (reason) {
      return {
        rowNumber: row.rowNumber,
        topic,
        category,
        priority: priorityText || "Medium",
        status: "INVALID",
        reason,
      };
    }

    const fingerprint = topicFingerprint(topic);
    if (seen.has(fingerprint)) {
      return {
        rowNumber: row.rowNumber,
        topic,
        category,
        priority,
        status: "DUPLICATE",
        reason: "This topic appears more than once in the file.",
      };
    }
    seen.add(fingerprint);

    return {
      rowNumber: row.rowNumber,
      topic,
      category,
      priority,
      status: "READY",
      candidate: { rowNumber: row.rowNumber, topic, category, priority, fingerprint },
    };
  });
}

export function markExistingTopicDuplicates(
  rows: TopicImportPreviewRow[],
  existingTitles: string[],
): TopicImportPreviewRow[] {
  const existingFingerprints = new Set(existingTitles.map(topicFingerprint));
  return rows.map((row) => {
    if (!row.candidate || !existingFingerprints.has(row.candidate.fingerprint)) return row;
    return {
      ...row,
      status: "DUPLICATE",
      reason: "This topic already exists in the Topic Library.",
      candidate: undefined,
    };
  });
}

export function safeImportFileName(fileName: string) {
  return fileName.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f]/g, "").slice(0, 200) || "topics";
}
