import { readProfile, saveProfile, webUser } from "../../../lib/auth";
import { errorResponse, readJson } from "../../../lib/http";
import { profileSchema } from "../../../lib/types";

export async function GET(request: Request) {
  const id = await webUser(request);
  if (!id) return new Response(null, { status: 401 });
  return Response.json({ profile: await readProfile(id) ?? null });
}
export async function PUT(request: Request) {
  const id = await webUser(request);
  if (!id) return new Response(null, { status: 401 });
  try {
    return Response.json({ profile: await saveProfile(id, profileSchema.parse(await readJson(request))) });
  } catch (error) { return errorResponse(error); }
}
