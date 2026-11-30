/* Explicit additive schema change only; never prisma db push/reset on existing books. */
const fs=require('node:fs');const {PrismaClient}=require('@prisma/client');
async function main(){
 if(process.env.KAN_BATCH_SCHEMA!=='1')throw new Error('Explicit schema opt-in required');
 process.loadEnvFile('.env.local');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('connection_limit','1');url.searchParams.set('socket_timeout','20');
 const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
 try{
  const columns=await db.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='Product'`);
  if(!columns.some(row=>row.column_name==='shop_id')||!columns.some(row=>row.column_name==='photo_url'))throw new Error('Unexpected Product schema');
  const sql=fs.readFileSync('prisma/changes/20261130_batch_ledger.sql','utf8');
  // DO block contains semicolons, so execute the reviewed statements explicitly.
  const statements=[...sql.matchAll(/ALTER TABLE "(?:Batch|SaleLine|StockMovement)" ADD COLUMN[^;]+;|CREATE INDEX CONCURRENTLY[^;]+;|DO \$\$[\s\S]+?END \$\$;|ALTER TABLE "(?:Batch|SaleLine|StockMovement)" VALIDATE[^;]+;/g)].map(match=>match[0]);
  if(statements.length!==14)throw new Error('Unexpected schema change statements');
  for(const statement of statements){
   if(statement.startsWith('CREATE INDEX CONCURRENTLY'))await db.$executeRawUnsafe(statement);
   else await db.$transaction(async tx=>{await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '3s'");await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '20s'");await tx.$executeRawUnsafe(statement);},{timeout:25000});
  }
  const verified=await db.$queryRawUnsafe(`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=current_schema() AND ((table_name='Batch' AND column_name IN ('ledger_tracked','batch_code','receive_id','unit_cost','manufactured_date')) OR (table_name='SaleLine' AND column_name='batch_id') OR (table_name='StockMovement' AND column_name IN ('batch_id','unit_cost')))`);
  if(verified.length!==8)throw new Error('Schema change incomplete');
  console.info(JSON.stringify({batchSchemaApplied:true,additiveOnly:true}));
 }finally{await db.$disconnect();}
}
main().catch(error=>{console.error('Batch schema action failed:',error.code??error.name);process.exitCode=1;});
