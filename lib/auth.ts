import { createHash, randomBytes, randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, eq, gt } from "drizzle-orm";
import { db, ready } from "./db";
import { account, carts, profiles, session, tokens, user, verification } from "./schema";
import { cities, evalProfileSchema, normalizeAllergen, type Profile } from "./types";

let auth: ReturnType<typeof createAuth>;
function createAuth() {
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",
    secret: process.env.BETTER_AUTH_SECRET ||
      (process.env.NODE_ENV === "production" ? undefined : "twiggy-local-dev-secret-change-before-deploying"),
    database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
    emailAndPassword: { enabled: true },
  });
}
export async function getAuth() {
  await ready();
  return auth ??= createAuth();
}
export async function webUser(request: Request) {
  return (await (await getAuth()).api.getSession({ headers: request.headers }))?.user.id;
}
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export async function mintToken(userId: string, lifetimeMinutes = 60) {
  await ready();
  const token = randomBytes(32).toString("base64url");
  await db.insert(tokens).values({ digest: digest(token), userId, expiresAt: new Date(Date.now() + lifetimeMinutes * 60_000) });
  return token;
}
export async function bearerUser(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
  if (!token) return;
  await ready();
  const [entry] = await db.select({ userId: tokens.userId }).from(tokens)
    .where(and(eq(tokens.digest, digest(token)), gt(tokens.expiresAt, new Date())));
  return entry?.userId;
}
export async function createEvalUser(input: unknown) {
  const data = evalProfileSchema.parse(input);
  const id = randomUUID();
  const [lat, lng] = cities[data.city];
  const now = new Date();
  await ready();
  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id, name: "Eval user", email: `${id}@eval.invalid`, emailVerified: false, createdAt: now, updatedAt: now,
    });
    await tx.insert(profiles).values({
      userId: id, data: { ...data, allergens: data.allergens.map(normalizeAllergen), lat, lng, address: `${data.city} demo address` },
    });
  });
  return { token: await mintToken(id) };
}

export async function readProfile(userId: string) {
  await ready();
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  return row?.data;
}
export async function saveProfile(userId: string, profile: Profile) {
  await ready();
  const data = { ...profile, allergens: [...new Set(profile.allergens.map(normalizeAllergen))] };
  await db.transaction(async (tx) => {
    await tx.insert(profiles).values({ userId, data }).onConflictDoUpdate({ target: profiles.userId, set: { data } });
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId));
    if (cart) await tx.update(carts).set({ data: { ...cart.data, revision: randomUUID() } }).where(eq(carts.userId, userId));
  });
  return data;
}
