# Twiggy Genie

Twiggy Genie is a friendly food planner backed by a simulated commerce API. Genie can recommend a dish, show faster or cheaper alternatives, and explain the current cart’s fit before checkout. The web agent and external assistants use the same bearer-authenticated MCP tools.

## Live submission

- [Genie web app](https://twiggy-genie-vert-one.vercel.app)
- [Streamable HTTP MCP endpoint](https://twiggy-genie-vert-one.vercel.app/mcp)
- [Service health](https://twiggy-genie-vert-one.vercel.app/api/health)
- [Full evaluation report](docs/eval-results.json)

## Run locally

Use Node.js 24 or newer. On Windows, use `npm.cmd` if PowerShell blocks the npm script shim.

```powershell
npm install
Copy-Item .env.example .env.local
npm run seed
npm run dev
```

Set `GOOGLE_GENERATIVE_AI_API_KEY` or `OPENROUTER_API_KEY` in `.env.local` to enable natural-language chat. Genie defaults to Gemini 3.5 Flash-Lite and accepts a model override with `GENIE_MODEL`. Node loads the seed configuration from `.env.local`; Next loads the same file for the app.

Open [Twiggy Genie](http://localhost:3000), sign up, and add a delivery profile. The local default is an embedded PostgreSQL database stored in `.twiggy/data`. Set `DATABASE_URL` to use PostgreSQL on a separate server. The seed retains all original IDs and loads 120 restaurants and 3,000 dishes. It can be rerun without duplicating records.

Try “Order something spicy and vegetarian under ₹300, delivered within 30 minutes, no peanuts.” Review the alternatives and cart, then try “make it two.” If the quantity no longer fits, Genie can suggest a cheaper choice or ask about the budget. No order is created until the checkout preview is approved.

## MCP setup

Connect through **Streamable HTTP** at `http://localhost:3000/mcp`. Supply the per-user token in the `Authorization: Bearer <token>` header. In the web app, **Profile → Get MCP token** creates a token for the signed-in account.

The evaluator can create a fresh user with this contract. Use `https://twiggy-genie-vert-one.vercel.app/api/eval/token` for the hosted app.

```powershell
$profile = @{
  diet = 'veg'
  allergens = @('peanut')
  city = 'Bengaluru'
  budget = 500
} | ConvertTo-Json
$evalUser = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/eval/token' -ContentType 'application/json' -Body $profile
```

The endpoint returns `{ "token": "..." }`. Diet values are `veg`, `jain`, `eggetarian`, and `nonveg`. The endpoint is available in development. Set `ENABLE_EVAL_TOKEN=true` on the hosted evaluation instance to make it available there.

In [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector), choose **Streamable HTTP**, enter the URL, and configure the bearer header using that token. List the tools and try this flow.

1. Call `search_restaurants` with `max_total: 300` and `max_eta_minutes: 30`, or call `get_menu` with `restaurant_id: "R001"`.
2. Call `add_to_cart` with a matching `dish_id` and `quantity: 1`. Use `view_cart` to inspect it.
3. Call `preview_order`, show the item list and total, and ask the user to approve. Call `place_order` with the returned `confirmation_id` after approval.
4. Above ₹2,000, the first `place_order` call returns a second-confirmation challenge. Ask the user again, then call with that ID and `confirm_high_total: true`.
5. Use `track_order` and `cancel_order` with the order ID. A simulated order can be cancelled before it goes out for delivery.

`add_to_cart` sets a line’s quantity. Quantity zero removes a line. The `items` array allows atomic swaps or edits. An explicit `replace_cart` switches the entire cart to another restaurant.

## Evaluator access and feature status

For a fresh web test login, open the live app and select **Create your account**. Use an email and password of your choice, then save a delivery profile. Signup works without an email verification step. For isolated MCP test access, mint a bearer token using `POST /api/eval/token` as shown above.

| Feature | Status |
| --- | --- |
| Account, profile, seeded catalog and private cart | Live |
| Eight authenticated MCP tools and the evaluator token endpoint | Live and smoke-tested |
| Friendly chat, alternatives, streaming tool trace and “Why it fits” | Live |
| Preview, approval, high-value reconfirmation, tracking and cancellation | Live with simulated orders |
| Live tracking push, preference memory and bonus features | Future work |

## AI usage log

| Stage | AI use |
| --- | --- |
| Planning | Codex helped compare product directions and turn the user's planner idea into an implementation plan. |
| Development | Codex authored and revised the web app, commerce API, MCP tools, guardrails, tests and documentation. |
| Release | Codex assisted with GitHub and Vercel publishing, database setup, smoke tests and eval analysis. |
| App runtime | Gemini 3.5 Flash-Lite interprets free-form requests and proposes tool calls. Application code validates cart changes and checkout. |

## Verification and evals

```powershell
npm run check
npm test
npm run build
npm run eval
```

Run the eval against a running Twiggy instance. Set `EVAL_BASE_URL` for a different URL. The runner processes the 40 supplied cases, creates a new user per case, and sends follow-up approval turns as needed. It writes per-case traces and aggregate task success, constraint violations, tool calls, latency, and estimated spend to `eval-results.json`. Estimates use token totals and configurable USD-per-million rates in `EVAL_INPUT_USD_PER_MILLION` and `EVAL_OUTPUT_USD_PER_MILLION`. Provider failures are recorded separately from task failures.

The production build and five automated integration tests passed. MCP Inspector discovered all eight tools over HTTP with a test bearer token. The public deployment passed the checkout smoke test. A browser walkthrough verified recommendations, the “Why it fits” cart, a ₹114 → ₹228 quantity change, and simulated placement after approval.

| Gemini 3.5 Flash-Lite release eval | Observed result |
| --- | ---: |
| Supplied cases completed | 40 / 40 |
| Task success | 39 / 40 (97.5%) |
| Detected constraint violations | 0 |
| Mean MCP tool calls per completed case | 3.65 |
| Mean end-to-end latency | 4.61 seconds |
| Estimated model spend | US$0.076 |

The full run used genuine Gemini inference through the locally hosted release candidate. Metrics are for completed attempts. Rate-limit cooldowns and failed attempts are excluded from latency and estimated spend.

The earlier free-model baseline completed 13 cases before quota ran out. Cases 2 and 8 exposed a runner gap. Genie offered qualifying dishes, but the runner had no follow-up to select one. The updated runner selects an offered dish, checks the preview and approves it. Both cases passed the release eval. Case 5 passed after the test user explicitly accepted a vegetarian substitute for paneer biryani, which is absent from the Pune seed, and confirmed the high-value cart twice. Case 34 was the release run’s sole failure. Genie reported no qualifying Hyderabad dessert and asked about raising the cap, leaving the cart empty.

To retest a subset without overwriting the full report, set `EVAL_CASE_IDS` to comma-separated IDs. The three starter prompts, option selection, quantity edits such as “make it two,” and checkout can also be exercised without external inference.

The runner checkpoints each completed case. If the provider interrupts a run, keep the same build, model, URL, rates and case selection, then rerun with `EVAL_RESUME=true`. Use `EVAL_RUN_LABEL` to identify the model and build, and `EVAL_REPORT_FILE` to preserve independent runs.

## Deploy

The included Dockerfile runs the app on port 3000. Set `DATABASE_URL`, `BETTER_AUTH_URL` to the public HTTPS origin, a strong `BETTER_AUTH_SECRET`, and one server-side model key. If internal requests need a different address, configure `TWIGGY_MCP_URL` to the trusted MCP URL. The runtime initializes the schema and seeds the catalog when it first receives a database request.

For Vercel use the Next.js preset, Node.js 24, and a dedicated PostgreSQL database. Its runtime requires `DATABASE_URL` for persistence across invocations. Give the app its database owner connection and keep the database URL and model key in server-side environment variables. The application schema enables row-level security so hosted data API roles cannot read the tables through implicit grants.

For a managed Postgres private CA, set `DATABASE_CA_PEM_BASE64` to the provider's PEM certificate encoded as base64. Database connections verify both the certificate and the host. The Supabase deployment uses its [published database root certificate](https://supabase.com/docs/guides/platform/ssl-enforcement).

Verify the evaluator-facing deployment with `npm run smoke` and `EVAL_BASE_URL` set to its public URL. The smoke run checks `/api/health`, obtains fresh bearer tokens, discovers the tools, and places and cancels a simulated order.

On a public deployment, configure a separate `EVAL_CHAT_SECRET` to restrict automated bearer-authenticated model usage. Set the same variable when running the chat eval. The public evaluator token endpoint and its MCP bearer tokens continue to work independently.

The evaluation endpoint is for the simulated deployment. All orders use simulated payment and delivery. Delivery estimates use straight-line distance with a travel multiplier and the supplied food prep times. If the profile omits coordinates, the web form uses the city centre. Allergen checks use the provided menu data, which has no kitchen cross-contact field.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the tool boundary and checkout design.
