import { configured, createClient } from "@/lib/supabase/server";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  if (!configured()) return NextResponse.redirect(new URL("/login", url.origin));
  const db = await createClient();
  const code = url.searchParams.get("code"),
    token = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const next =
    url.searchParams.get("next") === "/reset-password"
      ? "/reset-password"
      : "/";
  if (code) {
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  if (token && type && ["signup", "recovery", "email"].includes(type)) {
    const { error } = await db.auth.verifyOtp({ token_hash: token, type });
    if (!error)
      return NextResponse.redirect(
        new URL(type === "recovery" ? "/reset-password" : next, url.origin),
      );
  }
  return NextResponse.redirect(new URL("/login?error=expired", url.origin));
}
