const {PrismaClient}=require("@prisma/client");
const fs=require("node:fs");
async function main() {
  if(process.env.KAN_DOCUMENT_SCHEMA!=="1") throw new Error("Explicit document schema opt-in required");
  process.loadEnvFile(".env.local");
  const db=new PrismaClient();
  try {
    const sql=fs.readFileSync("prisma/changes/20261202_customer_documents.sql","utf8");
    await db.$transaction(async tx=>{
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      for(const statement of sql.split(";").map(s=>s.trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
    },{timeout:30000});
    await db.shop.findFirst({select:{document_logo:true,document_note:true}});
    console.info("Customer document columns applied and readable");
  } finally {await db.$disconnect();}
}
main().catch(error=>{console.error("Document migration failed:",error.code??error.name);process.exitCode=1;});
