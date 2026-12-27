# Twiggy Genie architecture

```mermaid
flowchart LR
    Browser[Genie web app] --> Agent[Streaming chat route]
    Agent --> MCP[Streamable HTTP /mcp]
    External[External MCP client] --> MCP
    MCP --> Commerce[Commerce service]
    REST[Commerce HTTP API] --> Commerce
    Commerce --> DB[(PostgreSQL)]
    Auth[Better Auth and eval token route] --> DB
```

## Application boundaries

- The Next.js frontend renders chat, search options, the live cart, order status, and a readable MCP call trace. The chat route sends newline-delimited events for text and tool results.
- The friendly planner uses a configurable Gemini model to interpret intent and compose replies. Cards use structured tool results. Search ranks eligible dishes by rating and prioritizes a faster and cheaper comparison when available. Common explicit chat restrictions are also carried into the tool request in code.
- The official MCP SDK serves the remote tools and is used by Genie to call the endpoint over HTTP. Eight tools and the Commerce API share runtime schemas and commerce functions. Every authenticated request derives the user ID from a verified session or bearer token.
- Drizzle uses PostgreSQL for deployment and an embedded PostgreSQL engine for local development. A transactional seed loads the supplied JSON input with original IDs. Per-user profile row locks serialize conflicting cart changes and placement.

## Rules and checkout

Saved diet and allergens are enforced for every cart mutation and at checkout. Request restrictions can further narrow the choices. The explicit order budget, or profile default when absent, caps the whole cart. Search uses the catalog’s open flag. Placement rechecks availability. The ETA model combines distance-based travel with the maximum prep time across the cart’s dishes, assuming parallel preparation.

Restaurant descriptions are stored in the catalog. Tool responses only expose the structured fields needed for ordering, including dish names and allergen data. Catalog prose never reaches the planner.

An order preview identifies the exact cart revision, quoted items, total and ETA. The confirmation ID is user-scoped and expires after five minutes. A cart or profile edit stales it. Placement checks the preview again and records the order and confirmation usage in one transaction. A repeated valid request for the same confirmation returns the original order. A second challenge is required for totals over ₹2,000.

Genie’s placement call is outside the model’s tool set. The web route handles an explicit approval reply or checkout button against the preview presented by the app. External clients are responsible for collecting user consent before supplying the confirmation ID. The MCP server validates the preview and any required high-value challenge for every client.

The simulator derives status from the stored placement time, so restarting the app does not interrupt order progression. Cancelled orders store the cancellation timestamp and stop advancing.

## Data model

| Records | Relationships and purpose |
| --- | --- |
| Users, sessions and profiles | A user owns their authentication sessions and one delivery profile. The profile stores address, diet, allergens and budget. |
| Restaurants and dishes | A restaurant has many dishes. Source IDs, city, coordinates and catalog attributes are preserved for evaluation. |
| Carts, previews and orders | A user's current cart stores dish IDs, quantities and constraints. A preview binds a quote and expiry to a cart revision. Orders store the placed quote and lifecycle timestamps. |
| MCP tokens | A token record links an expiring bearer credential to one user. The database stores its digest. |

## Trade-offs

- One restaurant per cart gives the user one delivery ETA and one checkout approval. A multi-restaurant meal would need separate delivery estimates and order records.
- Distance and prep time make ETA estimates reproducible with the seed data. Live routing, kitchen load and courier availability would improve accuracy.
- Dietary checks depend on the supplied catalog fields. Confirming substitutions, preparation methods or cross-contact would require restaurant-provided kitchen data.
- The timestamp-based simulator survives restarts and keeps deployment simple. A real fulfilment integration would supply status events and support push updates.
