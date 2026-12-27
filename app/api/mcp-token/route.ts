import { mintToken, webUser } from "../../../lib/auth";

export async function POST(request: Request) {
  const id = await webUser(request);
  if (!id) return new Response(null, { status: 401 });
  return Response.json({ token: await mintToken(id), expires_in: 3600 }, { headers: { "Cache-Control": "no-store" } });
}
