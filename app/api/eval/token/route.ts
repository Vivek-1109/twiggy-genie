import { createEvalUser } from "../../../../lib/auth";
import { errorResponse, readJson } from "../../../../lib/http";

export async function POST(request: Request) {
  if (process.env.ENABLE_EVAL_TOKEN !== "true" && process.env.NODE_ENV !== "development") {
    return new Response(null, { status: 404 });
  }
  try {
    return Response.json(await createEvalUser(await readJson(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
