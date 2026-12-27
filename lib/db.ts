import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle as pgDrizzle } from "drizzle-orm/node-postgres";
import { drizzle as liteDrizzle } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema";

type Database = ReturnType<typeof pgDrizzle<typeof schema>>;
const runtime = globalThis as typeof globalThis & { twiggyDb?: Database; twiggyReady?: Promise<void> };

export let db: Database;

async function initialize() {
  const ddl = await readFile(join(process.cwd(), "lib/migration.sql"), "utf8");
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(427731)`);
    for (const statement of ddl.split(";").map((part) => part.trim()).filter(Boolean)) {
      await tx.execute(sql.raw(statement));
    }
    const [first] = await tx.select({ id: schema.dishes.id }).from(schema.dishes).where(eq(schema.dishes.id, "D3000"));
    if (first) return;
    const [restaurantInput, dishInput] = await Promise.all([
      readFile(join(process.cwd(), "twiggy_genie_v1/restaurants.json"), "utf8"),
      readFile(join(process.cwd(), "twiggy_genie_v1/dishes.json"), "utf8"),
    ]);
    const restaurantRows: typeof schema.restaurants.$inferInsert[] = JSON.parse(restaurantInput);
    const dishRows: typeof schema.dishes.$inferInsert[] = JSON.parse(dishInput);
    if (restaurantRows.length !== 120 || dishRows.length !== 3000) throw new Error("Unexpected Twiggy dataset size");
    await tx.insert(schema.restaurants).values(restaurantRows).onConflictDoNothing();
    for (let offset = 0; offset < dishRows.length; offset += 250) {
      await tx.insert(schema.dishes).values(dishRows.slice(offset, offset + 250)).onConflictDoNothing();
    }
  });
}

export function ready() {
  if (process.env.VERCEL === "1" && !process.env.DATABASE_URL) {
    throw new Error("A persistent DATABASE_URL is required on Vercel.");
  }
  db = runtime.twiggyDb ??= process.env.DATABASE_URL
    ? pgDrizzle(new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 8000 }), { schema })
    : liteDrizzle(new PGlite(process.env.TWIGGY_DB_PATH || ".twiggy/data"), { schema }) as unknown as Database;
  return runtime.twiggyReady ??= initialize().catch((error) => {
    runtime.twiggyReady = undefined;
    throw error;
  });
}
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
