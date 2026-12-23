import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/sessions";
import { isAuthEnabled } from "@/lib/auth/feature-flags";

/** Minimal account binding for native offline clients; never returns session tokens. */
export async function GET(request: Request) {
  const enabled = isAuthEnabled();
  const user = enabled ? await getSessionUser(request.headers) : null;
  return NextResponse.json(
    {
      authenticated: !enabled || Boolean(user),
      accountId: enabled ? (user?.id ?? null) : "single-user",
    },
    { headers: { "Cache-Control": "no-store", Vary: "Cookie" } }
  );
}
