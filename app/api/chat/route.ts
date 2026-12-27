import { timingSafeEqual } from "node:crypto";
import { bearerUser, mintToken, readProfile, webUser } from "../../../lib/auth";
import { chatRequest, runChat } from "../../../lib/chat";
import { errorResponse, readJson } from "../../../lib/http";

export const runtime = "nodejs";
export const maxDuration = 120;
export async function POST(request: Request) {
  try {
    const externalUser = await bearerUser(request);
    const configuredSecret = process.env.EVAL_CHAT_SECRET;
    if (externalUser && configuredSecret) {
      const expected = Buffer.from(configuredSecret);
      const offered = Buffer.from(request.headers.get("x-twiggy-eval-secret") ?? "");
      if (expected.length !== offered.length || !timingSafeEqual(expected, offered)) {
        return Response.json({ message: "A dedicated evaluation credential is required for bearer-authenticated chat." }, { status: 403 });
      }
    }
    const user = externalUser ?? await webUser(request);
    if (!user) return new Response(null, { status: 401 });
    const profile = await readProfile(user);
    if (!profile) return Response.json({ message: "Set up your delivery profile first." }, { status: 409 });
    const input = chatRequest.parse(await readJson(request));
    if (input.messages.at(-1)?.role !== "user") return Response.json({ message: "Send a user message." }, { status: 400 });
    const token = externalUser ? request.headers.get("authorization")!.split(" ")[1] : await mintToken(user, 3);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true;
        const emit = (event: Record<string, unknown>) => {
          if (open && !request.signal.aborted) {
            try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); }
            catch { open = false; }
          }
        };
        try { await runChat(input, profile, token, emit, request.signal); }
        catch (error) {
          console.error("Genie chat request failed", error instanceof Error ? error.name : "Unknown error");
          emit({ type: "error", message: "Genie couldn’t connect to Twiggy. Please try again." });
        } finally {
          if (open) {
            try { controller.close(); }
            catch { /* Client disconnected. */ }
          }
        }
      },
    });
    return new Response(stream, { headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no",
    } });
  } catch (error) { return errorResponse(error); }
}
