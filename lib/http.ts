import { z } from "zod";
import { CommerceError } from "./commerce";
import { toolError } from "./tools";

export async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); }
  catch { throw new CommerceError("INVALID_JSON", "Provide a valid JSON request body.", 400); }
}

export function errorResponse(error: unknown) {
  return Response.json(toolError(error), { status: error instanceof CommerceError ? error.status : error instanceof z.ZodError ? 400 : 500 });
}
