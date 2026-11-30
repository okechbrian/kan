import {NextResponse} from "next/server";
export async function GET(){return NextResponse.json({error:"legacy_shops_retired",message:"Use the owner workspace and authorized branch catalogue copy."},{status:410,headers:{"Cache-Control":"private, no-store"}});}
export const POST=GET;
