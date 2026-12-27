import { z } from "zod";

export const cities = {
  Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567],
} as const;
export const citySchema = z.enum(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]);
export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const allergensSchema = z.array(z.string().trim().min(1).max(60)).max(30);
export const moneySchema = z.number().int().positive().max(100_000);
export const evalProfileSchema = z.object({ diet: dietSchema, allergens: allergensSchema, city: citySchema, budget: moneySchema });
export const profileSchema = evalProfileSchema.extend({
  address: z.string().trim().min(3).max(250),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type Profile = z.infer<typeof profileSchema>;

export const constraintsSchema = z.object({
  diet: dietSchema.optional(),
  allergens: allergensSchema.optional(),
  max_total: moneySchema.optional(),
  max_eta_minutes: z.number().int().positive().max(240).optional(),
});
export type Constraints = z.infer<typeof constraintsSchema>;
export const lineSchema = z.object({ dish_id: z.string().min(1).max(30), quantity: z.number().int().min(0).max(100) });
export type Line = z.infer<typeof lineSchema>;
export type Cart = { revision: string; lines: Line[]; constraints: Constraints };

export const quoteSchema = z.object({
  revision: z.string(),
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable(),
  items: z.array(z.object({
    dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(),
    line_total: z.number(), allergens: z.array(z.string()), spice_level: z.number(),
  })),
  total: z.number(), eta_minutes: z.number().nullable(),
  checks: z.object({
    diets: z.array(dietSchema), excluded_allergens: z.array(z.string()), max_total: z.number(),
    max_eta_minutes: z.number().nullable(), matches: z.boolean(),
  }),
});
export type Quote = z.infer<typeof quoteSchema>;
export type Order = { quote: Quote; address: string };

export function normalizeAllergen(input: string) {
  const value = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    peanuts: "peanut", groundnut: "peanut", groundnuts: "peanut", milk: "dairy",
    eggs: "egg", tree_nuts: "tree_nut", soya: "soy", prawns: "shellfish", shrimp: "shellfish",
  };
  return aliases[value] ?? value;
}
