import { productRankingResponse } from "../../../../lib/platform/product-rankings";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return productRankingResponse(request, "least");
}
