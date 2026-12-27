import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerUser } from "../../lib/auth";
import { makeServer } from "../../lib/tools";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const appOrigin = new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000").origin;
  if (origin && origin !== appOrigin) return new Response("Forbidden origin", { status: 403 });
  const userId = await bearerUser(request);
  if (!userId) return new Response("A valid Twiggy bearer token is required.", {
    status: 401, headers: { "WWW-Authenticate": "Bearer" },
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  const server = makeServer(userId);
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
export function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
export const DELETE = GET;
