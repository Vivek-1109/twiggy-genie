import { sql } from "drizzle-orm";
import { db, ready } from "../../../lib/db";

export const runtime = "nodejs";
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await ready();
    await db.execute(sql`SELECT 1`);
    return Response.json({ status: "ready" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
