import { count } from "drizzle-orm";
import { db, ready } from "../lib/db";
import { dishes, restaurants } from "../lib/schema";

await ready();
const [restaurantCount] = await db.select({ count: count() }).from(restaurants);
const [dishCount] = await db.select({ count: count() }).from(dishes);
console.log(`Seeded ${restaurantCount.count} restaurants and ${dishCount.count} dishes.`);
const connection = db.$client as { end?: () => Promise<unknown>; close?: () => Promise<unknown> };
if (connection.end) await connection.end();
else await connection.close?.();
