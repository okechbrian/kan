import {NextResponse} from "next/server";
import {getServerDb} from "../../../../../lib/server-db";
import {deviceIdentity} from "../../../../../lib/server-sync";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","Vary":"Authorization"};
export async function GET(request:Request,{params}:{params:{productId:string}}){
 const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!token)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const db=getServerDb();if(!db)return NextResponse.json({error:"Image unavailable"},{status:503,headers});
 try{
  const identity=await deviceIdentity(db,token);if(!identity)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
  const product=await db.product.findUnique({where:{id:params.productId},select:{shop_id:true,photo_url:true,photo_data:true}});
  const version=new URL(request.url).searchParams.get("v");
  if(!product||product.shop_id!==identity.shopId||!product.photo_data||!version||new URL(product.photo_url,"https://kan.local").searchParams.get("v")!==version)return NextResponse.json({error:"Image not found"},{status:404,headers});
  return NextResponse.json({image:product.photo_data},{headers});
 }catch{return NextResponse.json({error:"Image unavailable"},{status:503,headers});}
}
