/* Explicit additive schema change only; never prisma db push/reset on existing books. */
const fs=require('node:fs');const {PrismaClient}=require('@prisma/client');
async function main(){
 if(process.env.KAN_CATALOGUE_SCHEMA!=='1')throw new Error('Explicit schema opt-in required');
 process.loadEnvFile('.env.local');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('connection_limit','1');url.searchParams.set('socket_timeout','20');
 const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
 try{
  const columns=await db.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='Product'`);
  if(!columns.some(row=>row.column_name==='shop_id')||!columns.some(row=>row.column_name==='photo_url'))throw new Error('Unexpected Product schema');
  const sql=fs.readFileSync('prisma/changes/20261130_catalogue_variants.sql','utf8');
  // DO block contains semicolons, so execute the reviewed statements explicitly.
  const statements=[...sql.matchAll(/ALTER TABLE "Product" ADD COLUMN[^;]+;|CREATE INDEX CONCURRENTLY[^;]+;|DO \$\$[\s\S]+?END \$\$;|ALTER TABLE "Product" VALIDATE[^;]+;/g)].map(match=>match[0]);
  if(statements.length!==6)throw new Error('Unexpected schema change statements');
  for(const statement of statements){
   if(statement.startsWith('CREATE INDEX CONCURRENTLY'))await db.$executeRawUnsafe(statement);
   else await db.$transaction(async tx=>{await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '3s'");await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '20s'");await tx.$executeRawUnsafe(statement);},{timeout:25000});
  }
  const verified=await db.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='Product' AND column_name IN ('variant_of_id','variant_label','photo_data')`);
  if(verified.length!==3)throw new Error('Schema change incomplete');
  console.info(JSON.stringify({catalogueSchemaApplied:true,additiveOnly:true}));
 }finally{await db.$disconnect();}
}
main().catch(error=>{console.error('Catalogue schema action failed:',error.code??error.name);process.exitCode=1;});
