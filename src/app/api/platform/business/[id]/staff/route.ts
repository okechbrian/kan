import { NextResponse } from "next/server";
import { platformErrorResponse, sessionToken } from "../../../../../../lib/platform/http";
import { PlatformService } from "../../../../../../lib/platform/service";

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const service = PlatformService.create();
    const ctx = await service.requireSession(sessionToken(request));
    if (ctx.businessId !== params.id || ctx.role !== "owner") return NextResponse.json({error:"forbidden"},{status:403});
    return NextResponse.json({error:"Use Users & PINs on the paired till; email invitations are retired"},{status:409,headers:{"Cache-Control":"private, no-store"}});
  } catch (error) {
    return platformErrorResponse(error);
  }
}
