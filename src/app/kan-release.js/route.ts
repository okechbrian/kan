import { randomUUID } from "node:crypto";

// Prerender once per build. A changed import triggers the browser's worker update check.
export const dynamic = "force-static";

export function GET() {
  return new Response(`self.KAN_RELEASE = "${randomUUID()}";`, {
    headers: { "Content-Type": "application/javascript", "Cache-Control": "no-cache" },
  });
}
