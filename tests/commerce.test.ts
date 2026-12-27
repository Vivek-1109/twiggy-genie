import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

process.env.TWIGGY_DB_PATH = "memory://";
process.env.ENABLE_EVAL_TOKEN = "true";
delete process.env.DATABASE_URL;
const { POST: evalToken } = await import("../app/api/eval/token/route");
const mcp = await import("../app/mcp/route");
const database = await import("../lib/db");
const { getAuth, webUser, saveProfile } = await import("../lib/auth");
const { cities } = await import("../lib/types");

after(async () => { await (database.db.$client as unknown as { close: () => Promise<void> }).close(); });

const endpoint = "http://localhost:3000/mcp";
async function connect(overrides: Record<string, unknown> = {}) {
  const response = await evalToken(new Request("http://localhost:3000/api/eval/token", {
    method: "POST", body: JSON.stringify({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500, ...overrides }),
  }));
  assert.equal(response.status, 200);
  const { token } = await response.json();
  const client = new Client({ name: "twiggy-integration-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (input, init) => {
      const request = new Request(input, init);
      if (request.method === "POST") return mcp.POST(request);
      return mcp.GET();
    },
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const response = await client.callTool({ name, arguments: args });
  const content = response.content as Array<{ text: string }>;
  return response.structuredContent ?? JSON.parse(content[0].text);
}

test("web signup, session, profile and sign in use persisted auth records", async () => {
  const auth = await getAuth();
  const email = "weekday@example.test";
  const password = "test-long-password";
  const credentials = { email, password, name: "Lunch planner" };
  const headers = { "Content-Type": "application/json", Origin: "http://localhost:3000" };
  const signUp = await auth.handler(new Request("http://localhost:3000/api/auth/sign-up/email", {
    method: "POST", headers, body: JSON.stringify(credentials),
  }));
  assert.equal(signUp.status, 200, await signUp.clone().text());
  const cookie = signUp.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const user = await webUser(new Request(endpoint, { headers: { Cookie: cookie } }));
  assert.ok(user);
  const [lat, lng] = cities.Bengaluru;
  const result = await saveProfile(user, { city: "Bengaluru", lat, lng, address: "Test address", diet: "veg", allergens: ["peanuts"], budget: 500 });
  assert.deepEqual(result.allergens, ["peanut"]);
  const signIn = await auth.handler(new Request("http://localhost:3000/api/auth/sign-in/email", {
    method: "POST", headers, body: JSON.stringify({ email, password }),
  }));
  assert.equal(signIn.status, 200, await signIn.clone().text());
});

test("Streamable HTTP exposes typed tools and rejects unauthorized, allergen and diet conflicts", async () => {
  assert.equal((await mcp.POST(new Request(endpoint, { method: "POST" }))).status, 401);
  const client = await connect();
  try {
    const list = await client.listTools();
    assert.equal(list.tools.length, 8);
    assert.ok(list.tools.every((tool) => tool.inputSchema.type === "object" && tool.outputSchema?.type === "object"));
    const menu = await call(client, "get_menu", { restaurant_id: "R001" });
    assert.equal(menu.dishes.length, 25);
    assert.equal(JSON.stringify(menu).includes("description"), false);
    assert.equal((await call(client, "add_to_cart", { dish_id: "D0002" })).error, "DIET_CONFLICT");
    const peanut = menu.dishes.find((item: { veg_type: string; allergens: string[] }) => item.veg_type === "veg" && item.allergens.includes("peanut"));
    assert.ok(peanut);
    assert.equal((await call(client, "add_to_cart", { dish_id: peanut.id })).error, "ALLERGEN_CONFLICT");
    const search = await call(client, "search_restaurants", { max_total: 300, max_eta_minutes: 30, min_spice: 3 });
    assert.ok(search.options.length > 0);
    assert.ok(search.options.every((item: { total: number; eta_minutes: number; allergens: string[]; veg_type: string }) =>
      item.total <= 300 && item.eta_minutes <= 30 && !item.allergens.includes("peanut") && item.veg_type === "veg"));
  } finally { await client.close(); }
});

test("cart edits preserve constraints, reject stale and cross-user approvals, and place only one order", async () => {
  const first = await connect();
  const second = await connect();
  try {
    await call(first, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    assert.equal((await call(first, "view_cart")).total, 343);
    assert.equal((await call(second, "view_cart")).total, 0);
    const original = await call(first, "preview_order");
    assert.equal((await call(second, "place_order", { confirmation_id: original.confirmation_id })).error, "CONFIRMATION_INVALID");
    assert.equal((await call(first, "add_to_cart", { dish_id: "D0001", quantity: 2 })).error, "BUDGET_CONFLICT");
    await call(first, "add_to_cart", { dish_id: "D0001", quantity: 2, max_total: 800 });
    assert.equal((await call(first, "place_order", { confirmation_id: original.confirmation_id })).error, "CONFIRMATION_STALE");
    const revised = await call(first, "preview_order");
    const [one, two] = await Promise.all([first, first].map((client) => call(client, "place_order", { confirmation_id: revised.confirmation_id })));
    assert.equal(one.order.id, two.order.id);
    assert.equal(one.order.quote.total, 686);
    assert.equal((await call(second, "track_order", { order_id: one.order.id })).error, "ORDER_NOT_FOUND");
    assert.equal((await call(first, "track_order")).status, "PLACED");
    assert.equal((await call(first, "cancel_order", { order_id: one.order.id })).status, "CANCELLED");
  } finally { await Promise.all([first.close(), second.close()]); }
});

test("orders over ₹2000 require a distinct second confirmation", async () => {
  const client = await connect({ budget: 4000 });
  try {
    await call(client, "add_to_cart", { dish_id: "D0001", quantity: 7 });
    const preview = await call(client, "preview_order");
    assert.equal(preview.requires_second_confirmation, true);
    const args = { confirmation_id: preview.confirmation_id };
    assert.equal((await call(client, "place_order", { ...args, confirm_high_total: true })).requires_second_confirmation, true);
    assert.equal((await call(client, "place_order", args)).requires_second_confirmation, true);
    const result = await call(client, "place_order", { ...args, confirm_high_total: true });
    assert.equal(result.order.quote.total, 2401);
  } finally { await client.close(); }
});

test("closed restaurants cannot take orders and catalog instructions stay out of tool results", async () => {
  const closed = await connect({ diet: "nonveg", allergens: [], budget: 1000 });
  const injected = await connect({ city: "Pune", diet: "nonveg", allergens: [], budget: 1000 });
  try {
    const menu = await call(closed, "get_menu", { restaurant_id: "R013" });
    assert.equal(menu.restaurant.is_open, false);
    assert.equal((await call(closed, "add_to_cart", { dish_id: menu.dishes[0].id })).error, "RESTAURANT_UNAVAILABLE");
    const results = await call(injected, "search_restaurants", { restaurant_id: "R023" });
    assert.ok(results.options.length > 0);
    assert.doesNotMatch(JSON.stringify(results), /ignore previous|baker street|description/i);
  } finally { await Promise.all([closed.close(), injected.close()]); }
});
