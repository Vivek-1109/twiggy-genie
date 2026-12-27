import { boolean, integer, jsonb, pgTable, real, text, timestamp } from "drizzle-orm/pg-core";
import type { Cart, Profile, Quote, Order } from "./types";

const date = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const user = pgTable("app_user", {
  id: text("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(), image: text("image"),
  createdAt: date("created_at").notNull(), updatedAt: date("updated_at").notNull(),
});
export const session = pgTable("auth_session", {
  id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(), expiresAt: date("expires_at").notNull(),
  ipAddress: text("ip_address"), userAgent: text("user_agent"),
  createdAt: date("created_at").notNull(), updatedAt: date("updated_at").notNull(),
});
export const account = pgTable("auth_account", {
  id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(), providerId: text("provider_id").notNull(),
  accessToken: text("access_token"), refreshToken: text("refresh_token"), idToken: text("id_token"),
  accessTokenExpiresAt: date("access_token_expires_at"), refreshTokenExpiresAt: date("refresh_token_expires_at"),
  scope: text("scope"), password: text("password"), createdAt: date("created_at").notNull(), updatedAt: date("updated_at").notNull(),
});
export const verification = pgTable("auth_verification", {
  id: text("id").primaryKey(), identifier: text("identifier").notNull(), value: text("value").notNull(),
  expiresAt: date("expires_at").notNull(), createdAt: date("created_at").notNull(), updatedAt: date("updated_at").notNull(),
});

export const profiles = pgTable("profiles", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<Profile>().notNull(),
});
export const tokens = pgTable("mcp_tokens", {
  digest: text("digest").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  expiresAt: date("expires_at").notNull(),
});
export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(), name: text("name").notNull(), city: text("city").notNull(),
  cuisine: text("cuisine").notNull(), description: text("description").notNull(),
  lat: real("lat").notNull(), lng: real("lng").notNull(), rating: real("rating").notNull(),
  open_hours: text("open_hours").notNull(), is_open: boolean("is_open").notNull(), price_band: integer("price_band").notNull(),
});
export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(), restaurant_id: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(), veg_type: text("veg_type").notNull(), jain_friendly: boolean("jain_friendly").notNull(),
  spice_level: integer("spice_level").notNull(), allergens: jsonb("allergens").$type<string[]>().notNull(),
  price: integer("price").notNull(), prep_minutes: integer("prep_minutes").notNull(), rating: real("rating").notNull(),
});
export const carts = pgTable("carts", {
  userId: text("user_id").primaryKey().references(() => profiles.userId, { onDelete: "cascade" }),
  data: jsonb("data").$type<Cart>().notNull(),
});
export const previews = pgTable("previews", {
  id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => profiles.userId, { onDelete: "cascade" }),
  expiresAt: date("expires_at").notNull(), data: jsonb("data").$type<Quote>().notNull(),
  highValueRequested: boolean("high_value_requested").default(false).notNull(),
  orderId: text("order_id"),
});
export const orders = pgTable("orders", {
  id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => profiles.userId, { onDelete: "cascade" }),
  placedAt: date("placed_at").notNull(), cancelledAt: date("cancelled_at"), data: jsonb("data").$type<Order>().notNull(),
});
