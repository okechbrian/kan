const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_LAUNDRY_SCHEMA !== "1") throw new Error("Explicit laundry migration opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      const sql = readFileSync("prisma/changes/20261216_laundry_tickets.sql", "utf8");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await tx.$executeRawUnsafe(statement);
      }
    }, { timeout: 25000 });
    await db.laundryTicket.count();
    console.info("Laundry ticket schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => {
  console.error("Laundry migration failed:", error.code ?? error.name);
  process.exitCode = 1;
});
