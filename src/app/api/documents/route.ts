import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

const storageBucket = "parent-documents";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data: documents, error } = await supabase
      .from("knowledge_documents")
      .select("id, title, category, file_type, storage_path")
      .not("storage_path", "is", null)
      .order("category", { ascending: true })
      .order("title", { ascending: true });
    if (error) throw error;

    const results = await Promise.all((documents || []).map(async (document) => {
      const { data, error: linkError } = await supabase.storage
        .from(storageBucket)
        .createSignedUrl(document.storage_path, 60 * 60 * 24);
      if (linkError) {
        console.error("document link error", document.id, linkError.message);
        return null;
      }
      return {
        id: document.id,
        title: document.title,
        category: document.category || "מידע כללי",
        fileType: document.file_type,
        url: data.signedUrl,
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
