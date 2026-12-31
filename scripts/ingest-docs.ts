import dotenv from "dotenv";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pdfParse from "pdf-parse";
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import { createClient } from "@supabase/supabase-js";

const envPath = path.resolve(process.cwd(), ".env.local");
dotenv.config({ path: envPath });

const docsDirectory = path.resolve(process.cwd(), "docs");
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error(`Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Create .env.local next to package.json (${envPath}) and set both values there.`);
}
const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
const storageBucket = "parent-documents";

async function ensureStorageBucket() {
  const allowedMimeTypes = [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ];
  const { data, error } = await supabase.storage.getBucket(storageBucket);
  if (data && !error) {
    const { error: updateError } = await supabase.storage.updateBucket(storageBucket, { public: false, allowedMimeTypes });
    if (updateError) throw updateError;
    return;
  }
  const { error: createError } = await supabase.storage.createBucket(storageBucket, {
    public: false,
    fileSizeLimit: 50 * 1024 * 1024,
    allowedMimeTypes,
  });
  if (createError && !createError.message.toLowerCase().includes("already exists")) throw createError;
}

function categoryFor(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes("צליאק")) return "צליאק";
  if (lower.includes("אלרגיה")) return "אלרגיות";
  if (lower.includes("טבעונות") || lower.includes("טבעוני")) return "טבעונות";
  if (lower.includes("מתכונים")) return "מתכונים";
  if (lower.includes("רשמיות") || lower.includes("הנחיות")) return "הנחיות ומדיניות";
  if (lower.includes("חנוכה") || lower.includes("פסח") || lower.includes("שבועות") || lower.includes("ראש השנה") || lower.includes("לג בעומר")) return "חגים ואירועים";
  if (lower.includes("טיול") || lower.includes("פיקניק")) return "טיולים ופיקניקים";
  if (lower.includes("יום הולדת") || lower.includes("מסיבת") || lower.includes("קבלת שבת") || lower.includes("אירוח")) return "כיבוד ואירוח";
  return "תזונה בבית הספר";
}

function chunkText(text: string, size = 1400, overlap = 180) {
  const normalized = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + size, normalized.length);
    if (end < normalized.length) {
      const boundary = Math.max(normalized.lastIndexOf("\n", end), normalized.lastIndexOf(". ", end), normalized.lastIndexOf("; ", end));
      if (boundary > start + size * 0.55) end = boundary + 1;
    }
    const part = normalized.slice(start, end).trim();
    if (part.length > 30) chunks.push(part);
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

async function extractFile(filePath: string, fileName: string) {
  const buffer = await readFile(filePath);
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") {
    const parsed = await pdfParse(buffer);
    // pdf-parse separates pages with form-feed in most PDFs. If not, retain all text as one page.
    const pages = parsed.text.split("\f").map((text) => text.trim()).filter(Boolean);
    return pages.length ? pages.map((text, index) => ({ page: index + 1, text })) : [{ page: null, text: parsed.text }];
  }
  if (ext === ".docx") {
    const extracted = await mammoth.extractRawText({ buffer });
    return [{ page: null, text: extracted.value }];
  }
  const workbook = XLSX.read(buffer, { type: "buffer" });
  return workbook.SheetNames.map((sheetName) => ({
    page: null,
    text: `גיליון: ${sheetName}\n${XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName])}`,
  }));
}

async function main() {
  await ensureStorageBucket();
  const files = (await readdir(docsDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /\.pdf$|\.xlsx$|\.docx$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "he"));
  if (!files.length) throw new Error(`No PDF or XLSX files found in ${docsDirectory}`);

  for (const fileName of files) {
    const filePath = path.join(docsDirectory, fileName);
    const buffer = await readFile(filePath);
    const hash = createHash("sha256").update(buffer).digest("hex");
    const title = path.parse(fileName).name.replace(/\s*\(\d+\)$/, "");
    const fileType = path.extname(fileName).slice(1).toLowerCase();
    const { data: document, error: documentError } = await supabase
      .from("knowledge_documents")
      .upsert({ source_path: fileName, title, category: categoryFor(title), file_type: fileType, content_hash: hash, updated_at: new Date().toISOString() }, { onConflict: "source_path" })
      .select("id")
      .single();
    if (documentError) throw documentError;
    const storagePath = `${document.id}/source.${fileType}`;
    const contentType = fileType === "pdf"
      ? "application/pdf"
      : fileType === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const { error: uploadError } = await supabase.storage.from(storageBucket).upload(storagePath, buffer, {
      contentType,
      cacheControl: "3600",
      upsert: true,
    });
    if (uploadError) throw uploadError;
    const { error: storagePathError } = await supabase
      .from("knowledge_documents")
      .update({ storage_path: storagePath })
      .eq("id", document.id);
    if (storagePathError) throw storagePathError;
    const pages = await extractFile(filePath, fileName);
    const chunkRows = pages.flatMap(({ page, text }) => chunkText(text).map((content) => ({ document_id: document.id, page, content })));
    const { error: deleteError } = await supabase.from("knowledge_chunks").delete().eq("document_id", document.id);
    if (deleteError) throw deleteError;
    for (let offset = 0; offset < chunkRows.length; offset += 100) {
      const batch = chunkRows.slice(offset, offset + 100).map((row, index) => ({ ...row, chunk_index: offset + index }));
      const { error } = await supabase.from("knowledge_chunks").insert(batch);
      if (error) throw error;
    }
    console.log(`Indexed ${fileName}: ${chunkRows.length} chunks`);
  }
  console.log(`Finished indexing ${files.length} files.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
