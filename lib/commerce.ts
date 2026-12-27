import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, ready, type Transaction } from "./db";
import { carts, dishes, orders, previews, profiles, restaurants } from "./schema";
import { normalizeAllergen, type Cart, type Constraints, type Line, type Profile, type Quote } from "./types";

export class CommerceError extends Error {
  constructor(public code: string, message: string, public status = 409) { super(message); }
}
const emptyCart = (): Cart => ({ revision: "empty", lines: [], constraints: {} });
type Dish = typeof dishes.$inferSelect;
type Restaurant = typeof restaurants.$inferSelect;
type Store = Transaction | typeof db;
type Filters = Constraints & {
  query?: string; cuisine?: string; restaurant_id?: string; min_rating?: number;
  min_spice?: number; max_spice?: number; quantity?: number; limit?: number;
};

function requirements(profile: Profile, constraints: Constraints) {
  return {
    diets: [...new Set([profile.diet, ...(constraints.diet ? [constraints.diet] : [])])],
    excluded_allergens: [...new Set([...profile.allergens, ...(constraints.allergens ?? [])].map(normalizeAllergen))],
    max_total: constraints.max_total ?? profile.budget,
    max_eta_minutes: constraints.max_eta_minutes ?? null,
  };
}
function matchesDiet(dish: Dish, diet: Profile["diet"]) {
  switch (diet) {
    case "jain": return dish.veg_type === "veg" && dish.jain_friendly;
    case "veg": return dish.veg_type === "veg";
    case "eggetarian": return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "nonveg": return true;
  }
}
function dishProblem(dish: Dish, checks: ReturnType<typeof requirements>) {
  if (!checks.diets.every((diet) => matchesDiet(dish, diet))) return new CommerceError("DIET_CONFLICT", `${dish.name} conflicts with the active diet.`);
  if (!Array.isArray(dish.allergens)) return new CommerceError("ALLERGEN_UNKNOWN", "This dish has no allergen data.");
  const blocked = dish.allergens.map(normalizeAllergen).filter((allergen) => checks.excluded_allergens.includes(allergen));
  if (blocked.length) return new CommerceError("ALLERGEN_CONFLICT", `${dish.name} lists ${blocked.join(", ")}.`);
}
function eta(profile: Profile, restaurant: Restaurant, prep: number) {
  const rad = (value: number) => value * Math.PI / 180;
  const a = Math.sin(rad(restaurant.lat - profile.lat) / 2) ** 2 +
    Math.cos(rad(profile.lat)) * Math.cos(rad(restaurant.lat)) * Math.sin(rad(restaurant.lng - profile.lng) / 2) ** 2;
  const km = 6371 * 2 * Math.asin(Math.sqrt(Math.min(a, 1)));
  return prep + Math.max(4, Math.ceil(km * 1.3 / 24 * 60));
}
function restaurantView(restaurant: Restaurant) {
  return {
    id: restaurant.id, name: restaurant.name, city: restaurant.city, cuisine: restaurant.cuisine,
    rating: Math.round(restaurant.rating * 10) / 10, is_open: restaurant.is_open,
    open_hours: restaurant.open_hours, price_band: restaurant.price_band,
  };
}
function dishView(dish: Dish, restaurant: Restaurant, profile: Profile) {
  return { ...dish, rating: Math.round(dish.rating * 10) / 10, eta_minutes: eta(profile, restaurant, dish.prep_minutes), restaurant_name: restaurant.name };
}
async function getProfile(store: Store, id: string) {
  const [row] = await store.select().from(profiles).where(eq(profiles.userId, id));
  if (!row) throw new CommerceError("PROFILE_REQUIRED", "Set your delivery profile first.", 400);
  return row.data;
}
async function lockProfile(tx: Transaction, id: string) {
  const [row] = await tx.select().from(profiles).where(eq(profiles.userId, id)).for("update");
  if (!row) throw new CommerceError("PROFILE_REQUIRED", "Set your delivery profile first.", 400);
  return row.data;
}
async function getCart(store: Store, id: string) {
  const [row] = await store.select().from(carts).where(eq(carts.userId, id));
  return row?.data ?? emptyCart();
}
async function setCart(tx: Transaction, id: string, data: Cart) {
  await tx.insert(carts).values({ userId: id, data }).onConflictDoUpdate({ target: carts.userId, set: { data } });
}
function searchText(value: string) { return value.toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim(); }

export async function searchRestaurants(userId: string, filters: Filters) {
  await ready();
  const profile = await getProfile(db, userId);
  const checks = requirements(profile, filters);
  const local = await db.select().from(restaurants).where(and(eq(restaurants.city, profile.city), eq(restaurants.is_open, true)));
  const eligible = local.filter((restaurant) =>
    (!filters.restaurant_id || filters.restaurant_id === restaurant.id) &&
    (!filters.cuisine || searchText(restaurant.cuisine).includes(searchText(filters.cuisine))) &&
    restaurant.rating + 0.0001 >= (filters.min_rating ?? 0));
  if (!eligible.length) return { restaurants: [], options: [], checks };
  const menu = await db.select().from(dishes).where(inArray(dishes.restaurant_id, eligible.map(({ id }) => id)));
  const byId = new Map(eligible.map((restaurant) => [restaurant.id, restaurant]));
  const terms = searchText(filters.query ?? "").split(/\s+/).filter(Boolean);
  const quantity = filters.quantity ?? 1;
  const options = menu.flatMap((dish) => {
    const restaurant = byId.get(dish.restaurant_id)!;
    const target = searchText(`${dish.name} ${restaurant.name} ${restaurant.cuisine}`);
    if (terms.some((term) => !target.includes(term)) ||
      dishProblem(dish, checks) || dish.spice_level < (filters.min_spice ?? 1) ||
      dish.spice_level > (filters.max_spice ?? 5) || dish.price * quantity > checks.max_total) return [];
    const item = dishView(dish, restaurant, profile);
    return checks.max_eta_minutes !== null && item.eta_minutes > checks.max_eta_minutes
      ? [] : [{ ...item, quantity, total: item.price * quantity }];
  }).sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.total - b.total || a.id.localeCompare(b.id));
  const primary = options[0];
  const faster = primary && options.filter((item) => item.eta_minutes < primary.eta_minutes)
    .sort((a, b) => a.eta_minutes - b.eta_minutes)[0];
  const cheaper = primary && options.filter((item) => item.total < primary.total && item.id !== faster?.id)
    .sort((a, b) => a.total - b.total)[0];
  const ranked = [primary, faster, cheaper, ...options].filter((item): item is NonNullable<typeof item> => !!item);
  const unique = [...new Map(ranked.map((item) => [item.id, item])).values()];
  const matchingIds = [...new Set(unique.map((item) => item.restaurant_id))];
  return {
    restaurants: matchingIds.slice(0, filters.limit ?? 8).map((id) => ({
      ...restaurantView(byId.get(id)!),
      matches: unique.filter((item) => item.restaurant_id === id).slice(0, 3),
    })),
    options: unique.slice(0, filters.limit ?? 8), checks,
  };
}

export async function getMenu(userId: string, restaurantId: string) {
  await ready();
  const profile = await getProfile(db, userId);
  const [restaurant] = await db.select().from(restaurants).where(and(eq(restaurants.id, restaurantId), eq(restaurants.city, profile.city)));
  if (!restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "Restaurant unavailable for this city.", 404);
  const menu = await db.select().from(dishes).where(eq(dishes.restaurant_id, restaurantId)).orderBy(asc(dishes.id));
  const checks = requirements(profile, {});
  return { restaurant: restaurantView(restaurant), dishes: menu.map((dish) => ({
    ...dishView(dish, restaurant, profile), profile_match: !dishProblem(dish, checks),
  })) };
}

async function quote(store: Store, profile: Profile, cart: Cart, enforce = true): Promise<Quote> {
  const checks = requirements(profile, cart.constraints);
  const ids = cart.lines.map((item) => item.dish_id);
  const menu = ids.length ? await store.select().from(dishes).where(inArray(dishes.id, ids)) : [];
  const byId = new Map(menu.map((dish) => [dish.id, dish]));
  const [restaurant] = menu.length ? await store.select().from(restaurants).where(eq(restaurants.id, menu[0].restaurant_id)) : [];
  const issues: CommerceError[] = [];
  if (ids.length && (!restaurant?.is_open || restaurant.city !== profile.city)) issues.push(new CommerceError("RESTAURANT_UNAVAILABLE", "This restaurant is closed or outside your city."));
  if (new Set(menu.map((dish) => dish.restaurant_id)).size > 1) issues.push(new CommerceError("MIXED_RESTAURANTS", "A cart can contain dishes from one restaurant."));
  if (ids.length !== menu.length) throw new CommerceError("DISH_NOT_FOUND", "A dish could not be found.", 404);
  const items = cart.lines.map(({ dish_id, quantity }) => {
    const dish = byId.get(dish_id)!;
    const issue = dishProblem(dish, checks);
    if (issue) issues.push(issue);
    return { dish_id, name: dish.name, quantity, unit_price: dish.price, line_total: dish.price * quantity,
      allergens: dish.allergens, spice_level: dish.spice_level };
  });
  const total = items.reduce((sum, item) => sum + item.line_total, 0);
  const eta_minutes = restaurant ? eta(profile, restaurant, Math.max(...menu.map((dish) => dish.prep_minutes))) : null;
  if (total > checks.max_total) issues.push(new CommerceError("BUDGET_CONFLICT", `That cart would cost ₹${total}. Your current cap is ₹${checks.max_total}.`));
  if (eta_minutes !== null && checks.max_eta_minutes !== null && eta_minutes > checks.max_eta_minutes) {
    issues.push(new CommerceError("ETA_CONFLICT", `Estimated delivery is ${eta_minutes} min, beyond your ${checks.max_eta_minutes}-minute limit.`));
  }
  if (enforce && issues.length) throw issues[0];
  return { revision: cart.revision, restaurant_id: restaurant?.id ?? null, restaurant_name: restaurant?.name ?? null,
    items, total, eta_minutes, checks: { ...checks, matches: issues.length === 0 } };
}

export async function viewCart(id: string) {
  await ready();
  return db.transaction(async (tx) => quote(tx, await lockProfile(tx, id), await getCart(tx, id), false));
}
export async function editCart(id: string, updates: Line[], constraints: Constraints = {}, replace = false) {
  await ready();
  return db.transaction(async (tx) => {
    const profile = await lockProfile(tx, id);
    const current = await getCart(tx, id);
    const lines = new Map((replace ? [] : current.lines).map((line) => [line.dish_id, line]));
    for (const line of updates) {
      if (line.quantity === 0) lines.delete(line.dish_id);
      else lines.set(line.dish_id, line);
    }
    if (lines.size > 30) throw new CommerceError("CART_LIMIT", "The cart can contain up to 30 distinct dishes.");
    const cart: Cart = { revision: randomUUID(), lines: [...lines.values()], constraints: mergeConstraints(current.constraints, constraints) };
    const result = await quote(tx, profile, cart);
    await setCart(tx, id, cart);
    return result;
  });
}
function mergeConstraints(current: Constraints, updates: Constraints): Constraints {
  return {
    ...current, ...updates,
    allergens: [...new Set([...(current.allergens ?? []), ...(updates.allergens ?? [])].map(normalizeAllergen))].sort(),
  };
}
export async function previewOrder(id: string, constraints: Constraints = {}) {
  await ready();
  return db.transaction(async (tx) => {
    const profile = await lockProfile(tx, id);
    const current = await getCart(tx, id);
    const next = mergeConstraints(current.constraints, constraints);
    const changed = current.constraints.diet !== next.diet || current.constraints.max_total !== next.max_total ||
      current.constraints.max_eta_minutes !== next.max_eta_minutes ||
      (current.constraints.allergens ?? []).join(",") !== (next.allergens ?? []).join(",");
    const cart = changed ? { ...current, constraints: next, revision: randomUUID() } : current;
    const snapshot = await quote(tx, profile, cart);
    if (!snapshot.items.length) throw new CommerceError("EMPTY_CART", "Add a dish before previewing your order.");
    if (changed) await setCart(tx, id, cart);
    const confirmation_id = randomUUID();
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    await tx.insert(previews).values({ id: confirmation_id, userId: id, data: snapshot, expiresAt });
    return { ...snapshot, confirmation_id, expires_at: expiresAt.toISOString(), requires_second_confirmation: snapshot.total > 2000 };
  });
}
const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
function orderView(row: typeof orders.$inferSelect) {
  const elapsed = Date.now() - row.placedAt.getTime();
  const stage = Math.max(0, [0, 10, 25, 55, 90].findLastIndex((seconds) => elapsed >= seconds * 1000));
  return { id: row.id, status: row.cancelledAt ? "CANCELLED" as const : stages[stage], placed_at: row.placedAt.toISOString(),
    cancelled_at: row.cancelledAt?.toISOString() ?? null, ...row.data };
}
async function findOrder(store: Store, id: string, orderId?: string) {
  const [row] = await store.select().from(orders)
    .where(and(eq(orders.userId, id), orderId ? eq(orders.id, orderId) : undefined))
    .orderBy(desc(orders.placedAt)).limit(1);
  if (!row) throw new CommerceError("ORDER_NOT_FOUND", "I couldn't find that order.", 404);
  return row;
}
export async function placeOrder(id: string, confirmationId: string, confirmHighTotal = false) {
  await ready();
  return db.transaction(async (tx) => {
    const profile = await lockProfile(tx, id);
    const [preview] = await tx.select().from(previews).where(and(eq(previews.id, confirmationId), eq(previews.userId, id)));
    if (!preview || preview.expiresAt.getTime() <= Date.now()) throw new CommerceError("CONFIRMATION_INVALID", "Get a new preview before placing the order.");
    if (preview.orderId) return { order: orderView(await findOrder(tx, id, preview.orderId)) };
    const cart = await getCart(tx, id);
    if (cart.revision !== preview.data.revision) throw new CommerceError("CONFIRMATION_STALE", "The cart changed. Approve a new preview.");
    const current = await quote(tx, profile, cart);
    if (current.total !== preview.data.total || current.eta_minutes !== preview.data.eta_minutes ||
        current.items.some((item, index) => item.unit_price !== preview.data.items[index]?.unit_price)) {
      throw new CommerceError("CONFIRMATION_STALE", "The price or ETA changed. Approve a new preview.");
    }
    if (current.total > 2000 && (!preview.highValueRequested || !confirmHighTotal)) {
      await tx.update(previews).set({ highValueRequested: true }).where(eq(previews.id, confirmationId));
      return { requires_second_confirmation: true as const, total: current.total, confirmation_id: confirmationId };
    }
    const [row] = await tx.insert(orders).values({ id: randomUUID(), userId: id, placedAt: new Date(),
      data: { quote: current, address: profile.address } }).returning();
    await tx.update(previews).set({ orderId: row.id }).where(eq(previews.id, confirmationId));
    await setCart(tx, id, { ...emptyCart(), revision: randomUUID() });
    return { order: orderView(row) };
  });
}
export async function trackOrder(id: string, orderId?: string) {
  await ready();
  return orderView(await findOrder(db, id, orderId));
}
export async function cancelOrder(id: string, orderId: string) {
  await ready();
  return db.transaction(async (tx) => {
    await lockProfile(tx, id);
    const row = await findOrder(tx, id, orderId);
    const view = orderView(row);
    if (view.status === "CANCELLED") return view;
    if (view.status === "OUT_FOR_DELIVERY" || view.status === "DELIVERED") {
      throw new CommerceError("TOO_LATE_TO_CANCEL", "Cancellation is unavailable once the order is out for delivery.");
    }
    const [updated] = await tx.update(orders).set({ cancelledAt: new Date() }).where(eq(orders.id, orderId)).returning();
    return orderView(updated);
  });
}
