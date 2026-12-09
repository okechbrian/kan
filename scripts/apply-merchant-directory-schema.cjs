const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_DIRECTORY_SCHEMA !== "1") throw new Error("Explicit directory schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    const sql = readFileSync("prisma/changes/20261207_merchant_discovery.sql", "utf8");
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='20s'");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
    }, { timeout: 30000 });
    await db.merchantProfile.findFirst({ select: { revision: true } });
    console.info("Merchant directory schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Merchant directory migration failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
