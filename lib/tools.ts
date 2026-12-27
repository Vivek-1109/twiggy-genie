import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { cancelOrder, editCart, getMenu, placeOrder, previewOrder, searchRestaurants, trackOrder, viewCart } from "./commerce";
import { constraintsSchema, dietSchema, lineSchema, quoteSchema } from "./types";

const short = z.string().trim().min(1).max(120);
const searchInput = constraintsSchema.extend({
  query: short.optional(), cuisine: short.optional(), restaurant_id: short.optional(),
  min_rating: z.number().min(0).max(5).optional(), min_spice: z.number().int().min(1).max(5).optional(),
  max_spice: z.number().int().min(1).max(5).optional(), quantity: z.number().int().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(20).optional(),
});
const restaurant = z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
  rating: z.number(), is_open: z.boolean(), open_hours: z.string(), price_band: z.number() });
const dish = z.object({ id: z.string(), restaurant_id: z.string(), restaurant_name: z.string(), name: z.string(),
  veg_type: z.string(), jain_friendly: z.boolean(), spice_level: z.number(), allergens: z.array(z.string()),
  price: z.number(), prep_minutes: z.number(), rating: z.number(), eta_minutes: z.number() });
const option = dish.extend({ total: z.number(), quantity: z.number() });
const checks = z.object({ diets: z.array(dietSchema), excluded_allergens: z.array(z.string()), max_total: z.number(),
  max_eta_minutes: z.number().nullable() });
const order = z.object({ id: z.string(), status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  placed_at: z.string(), cancelled_at: z.string().nullable(), quote: quoteSchema, address: z.string() });

function define<I extends z.ZodObject, O extends z.ZodObject>(
  description: string, input: I, output: O, run: (userId: string, args: z.output<I>) => Promise<z.input<O>>,
) {
  async function invoke(userId: string, args: unknown) {
    return output.parse(await run(userId, input.parse(args)));
  }
  return {
    description, input, invoke,
    register(server: McpServer, name: string, userId: string) {
      const inputSchema: z.ZodObject = input;
      const outputSchema: z.ZodObject = output;
      server.registerTool(name, { description, inputSchema, outputSchema }, async (args): Promise<CallToolResult> => {
        try {
          const value = await invoke(userId, args);
          return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: JSON.stringify(toolError(error)) }] };
        }
      });
    },
  };
}
export function toolError(error: unknown) {
  if (error instanceof z.ZodError) return { error: "INVALID_INPUT", message: error.issues.map((issue) => issue.message).join("; ") };
  if (error instanceof Error && "code" in error && "status" in error) return { error: String(error.code), message: error.message };
  console.error("Twiggy request failed", error instanceof Error ? error.name : "Unexpected error");
  return { error: "INTERNAL_ERROR", message: "Twiggy couldn't complete that request." };
}
export const tools = {
  search_restaurants: define(
    "Find open restaurants and matching dishes in the user's city. Apply dish, cuisine, diet, allergens, cart budget, delivery ETA, rating, quantity and spice filters together. Options are ranked, with a faster and cheaper option prioritized when available.",
    searchInput, z.object({ restaurants: z.array(restaurant.extend({ matches: z.array(option) })), options: z.array(option), checks }),
    searchRestaurants,
  ),
  get_menu: define("Get menu items and profile compatibility by restaurant ID.",
    z.object({ restaurant_id: short }), z.object({ restaurant, dishes: z.array(dish.extend({ profile_match: z.boolean() })) }),
    (id, input) => getMenu(id, input.restaurant_id)),
  add_to_cart: define(
    "Set an exact quantity for a dish. Use quantity 0 to remove. Use items for atomic edits or swaps. Set replace_cart only if the user asked to start over or switch restaurants. Pass the active request constraints.",
    constraintsSchema.extend({ dish_id: short.optional(), quantity: lineSchema.shape.quantity.optional(),
      items: z.array(lineSchema).min(1).max(30).optional(), replace_cart: z.boolean().optional() }),
    quoteSchema, (id, args) => {
      const { dish_id, quantity, items, replace_cart, ...constraints } = args;
      const lines = items ?? [lineSchema.parse({ dish_id, quantity: quantity ?? 1 })];
      return editCart(id, lines, constraints, replace_cart);
    },
  ),
  view_cart: define("Read current cart, totals and constraint checks.", z.object({}), quoteSchema, viewCart),
  preview_order: define("Get a time-limited checkout preview for the current cart. Show the order and ask the user to approve it.",
    constraintsSchema, quoteSchema.extend({ confirmation_id: z.string(), expires_at: z.string(), requires_second_confirmation: z.boolean() }),
    previewOrder),
  place_order: define("Place the order after the user approves a current preview. If a second approval is requested, ask the user again before setting confirm_high_total.",
    z.object({ confirmation_id: z.uuid(), confirm_high_total: z.boolean().optional() }),
    z.object({ order: order.optional(), requires_second_confirmation: z.literal(true).optional(),
      total: z.number().optional(), confirmation_id: z.string().optional() }),
    (id, args) => placeOrder(id, args.confirmation_id, args.confirm_high_total)),
  track_order: define("Track a specific order or the user's latest order.", z.object({ order_id: z.uuid().optional() }), order,
    (id, args) => trackOrder(id, args.order_id)),
  cancel_order: define("Cancel a specified order after the user asks to cancel it.", z.object({ order_id: z.uuid() }), order,
    (id, args) => cancelOrder(id, args.order_id)),
};
export type ToolName = keyof typeof tools;
export function makeServer(userId: string) {
  const server = new McpServer({ name: "twiggy-genie", version: "0.1.0" });
  for (const [name, definition] of Object.entries(tools)) definition.register(server, name, userId);
  return server;
}
