const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_FASHION_SCHEMA !== "1") throw new Error("Explicit fashion migration opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      const sql = readFileSync("prisma/changes/20261216_fashion_jobs.sql", "utf8");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await tx.$executeRawUnsafe(statement);
      }
    }, { timeout: 25000 });
    await db.laundryTicket.findFirst({ where: { kind: "fashion" } });
    console.info("Fashion ticket schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => {
  console.error("Fashion migration failed:", error.code ?? error.name);
  process.exitCode = 1;
});
