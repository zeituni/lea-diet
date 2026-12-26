import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc("get_chat_quota_remaining", { p_daily_limit: 80 });
    if (error) throw error;
    return NextResponse.json({ remaining: Number(data), limit: 80 }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("quota route error", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "לא ניתן לטעון כרגע את יתרת המכסה." }, { status: 500 });
  }
}
