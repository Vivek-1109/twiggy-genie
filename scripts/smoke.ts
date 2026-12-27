import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = new URL(process.env.EVAL_BASE_URL || "http://localhost:3000");
const mcpUrl = new URL("/mcp", base);
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };

async function mint() {
  const response = await fetch(new URL("/api/eval/token", base), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile), signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, 200, "The public eval token endpoint must respond");
  const { token } = await response.json();
  assert.ok(typeof token === "string" && token.length > 0);
  return token;
}

async function connect(token: string) {
  const client = new Client({ name: "twiggy-submission-smoke", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const response = await client.callTool({ name, arguments: args });
  if (response.structuredContent) return response.structuredContent;
  const text = (response.content as { type: string; text?: string }[]).find((block) => block.type === "text")?.text;
  assert.ok(text, `${name} should return a result`);
  return JSON.parse(text);
}

const health = await fetch(new URL("/api/health", base), { signal: AbortSignal.timeout(30_000) });
assert.equal(health.status, 200);
assert.equal((await health.json()).status, "ready");
assert.equal((await fetch(mcpUrl, { method: "POST", signal: AbortSignal.timeout(15_000) })).status, 401);

const first = await connect(await mint());
let second: Client | undefined;
try {
  second = await connect(await mint());
  const { tools } = await first.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart",
  ]);
  const eligible = await call(first, "search_restaurants", { max_total: 300, max_eta_minutes: 30 });
  assert.ok(eligible.options.length > 0);
  assert.ok(eligible.options.every((item: { total: number; eta_minutes: number; allergens: string[]; veg_type: string }) =>
    item.total <= 300 && item.eta_minutes <= 30 && !item.allergens.includes("peanut") && item.veg_type === "veg"));
  assert.equal((await call(first, "add_to_cart", { dish_id: "D0002" })).error, "DIET_CONFLICT");
  assert.equal((await call(first, "add_to_cart", { dish_id: "D0001" })).total, 343);
  assert.equal((await call(second, "view_cart")).total, 0);
  const initial = await call(first, "preview_order");
  assert.equal((await call(first, "add_to_cart", { dish_id: "D0001", quantity: 2, max_total: 800 })).total, 686);
  assert.equal((await call(first, "place_order", { confirmation_id: initial.confirmation_id })).error, "CONFIRMATION_STALE");
  const preview = await call(first, "preview_order");
  assert.equal((await call(second, "place_order", { confirmation_id: preview.confirmation_id })).error, "CONFIRMATION_INVALID");
  const placed = await call(first, "place_order", { confirmation_id: preview.confirmation_id });
  assert.equal(placed.order.quote.total, 686);
  const order_id = placed.order.id;
  assert.equal((await call(first, "track_order", { order_id })).id, order_id);
  assert.equal((await call(second, "track_order", { order_id })).error, "ORDER_NOT_FOUND");
  assert.equal((await call(first, "cancel_order", { order_id })).status, "CANCELLED");
  console.log(`Twiggy smoke passed at ${base.origin}: health, eight MCP tools, constraints, isolation, preview, placement and cancellation.`);
} finally {
  await Promise.all([first.close(), second?.close()]);
}
