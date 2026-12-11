const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_PRODUCTION_SCHEMA !== "1") throw new Error("Explicit production migration opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      const sql = readFileSync("prisma/changes/20261211_production_posting.sql", "utf8");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await tx.$executeRawUnsafe(statement);
      }
    }, { timeout: 25000 });
    await db.productionRun.findFirst({ select: { posted_code: true, manifest: true } });
    console.info("Production schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => {
  console.error("Production migration failed:", error.code ?? error.name);
  process.exitCode = 1;
});
