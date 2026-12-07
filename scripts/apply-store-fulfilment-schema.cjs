const { PrismaClient } = require("@prisma/client");
const fs = require("node:fs");

async function main() {
  if (process.env.KAN_FULFILMENT_SCHEMA !== "1") throw new Error("Explicit fulfilment schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      const sql = fs.readFileSync("prisma/changes/20261207_store_fulfilment.sql", "utf8");
      for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
    }, { timeout: 30000 });
    await db.storeOrder.findFirst({ select: { revision: true, sale: { select: { delivery_fee: true } }, reservations: true } });
    console.info("Fulfilment schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Fulfilment migration failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
