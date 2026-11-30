import { NextResponse } from "next/server";

// Cached offline verifiers and till tokens are not owner-account credentials.
// Pair through the existing owner-session + PIN flow instead.
export async function POST(_request: Request) {
  return NextResponse.json({
    error: "legacy_pairing_retired",
    message: "Sign in to your owner workspace and use Connect till for an existing branch.",
  }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
}
