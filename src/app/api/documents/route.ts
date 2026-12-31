import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

const storageBucket = "parent-documents";

// Keep the public library in the same order as the files in docs/.
const documentOrder = [
  "אמנת תזונה ללא נספחים - לאה גולדברג.pdf",
  "מדריך כיבוד 01 - קבלת שבת בכיתה.pdf",
  "מדריך כיבוד 02 - יום הולדת בכיתה.pdf",
  "מדריך כיבוד 03 - יום הולדת בגינה.pdf",
  "מדריך כיבוד 04 - אירוח מצומצם בבית.pdf",
  "מדריך כיבוד 05 - טיול יום כיתתי.pdf",
  "מדריך כיבוד 06 - טיול כיתתי עם לינה.pdf",
  "מדריך כיבוד 07 - קופסת ארוחת בוקר.pdf",
  "מדריך כיבוד 08 - ראש השנה בכיתה.pdf",
  "מדריך כיבוד 09 - חנוכה בכיתה.pdf",
  "מדריך כיבוד 10 - פסח בכיתה.pdf",
  "מדריך כיבוד 11 - לג בעומר - ערב מדורה.pdf",
  "מדריך כיבוד 12 - שבועות בכיתה.pdf",
  "מדריך כיבוד 13 - מסיבת סיום.pdf",
  "מדריך כיבוד 14 - טו בשבט בכיתה.pdf",
  "מדריך כיבוד 15 - פורים בכיתה.pdf",
  "מסמכים והנחיות רשמיות - תזונה בבתי ספר.pdf",
  "נספח 1 - מזון אולטרה-מעובד (3).pdf",
  "נספח 2 - צליאק (1).pdf",
  "נספח 3 - אלרגיה למזון (1).pdf",
  "נספח 4 - טבעונות.pdf",
  "ספר מתכונים - לאה גולדברג (1).pdf",
  "רשימת כיבוד בריא ומקיים - פיקניק כיתתי (1).xlsx",
];
const documentOrderIndex = new Map(documentOrder.map((fileName, index) => [fileName, index]));

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data: documents, error } = await supabase
      .from("knowledge_documents")
      .select("id, title, category, file_type, storage_path, source_path")
      .not("storage_path", "is", null)
      .order("category", { ascending: true })
      .order("title", { ascending: true });
    if (error) throw error;

    const publicDocuments = (documents || []).filter((document) => documentOrderIndex.has(document.source_path));
    publicDocuments.sort((left, right) => {
      const leftIndex = documentOrderIndex.get(left.source_path) ?? documentOrder.length;
      const rightIndex = documentOrderIndex.get(right.source_path) ?? documentOrder.length;
      return leftIndex - rightIndex || left.title.localeCompare(right.title, "he");
    });

    const results = await Promise.all(publicDocuments.map(async (document) => {
      const { data, error: linkError } = await supabase.storage
        .from(storageBucket)
        .createSignedUrl(document.storage_path, 60 * 60 * 24);
      if (linkError || !data) {
        console.error("document link error", document.id, linkError?.message || "missing signed URL");
        return null;
      }
      const { data: downloadData, error: downloadError } = await supabase.storage
        .from(storageBucket)
        .createSignedUrl(document.storage_path, 60 * 60 * 24, { download: document.source_path });
      if (downloadError || !downloadData) {
        console.error("document download link error", document.id, downloadError?.message || "missing download URL");
        return null;
      }
      return {
        id: document.id,
        title: document.title.replace(/\s*\(\d+\)\s*$/, "").trim(),
        category: document.category || "מידע כללי",
        fileType: document.file_type,
        url: data.signedUrl,
        downloadUrl: downloadData.signedUrl,
      };
    }));

    return NextResponse.json({ documents: results.filter(Boolean) }, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (error) {
    console.error("documents route error", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "לא ניתן לטעון כרגע את ספריית המסמכים." }, { status: 500 });
  }
}
