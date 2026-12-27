import { bearerUser, webUser } from "../../../../lib/auth";
import { errorResponse, readJson } from "../../../../lib/http";
import { tools, type ToolName } from "../../../../lib/tools";

type Context = { params: Promise<{ action: string }> };
export async function POST(request: Request, context: Context) {
  const userId = await bearerUser(request) ?? await webUser(request);
  if (!userId) return new Response(null, { status: 401 });
  const { action } = await context.params;
  if (!Object.hasOwn(tools, action)) return new Response(null, { status: 404 });
  try {
    return Response.json(await tools[action as ToolName].invoke(userId, await readJson(request)));
  } catch (error) { return errorResponse(error); }
}
