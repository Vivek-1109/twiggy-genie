import { getAuth } from "../../../../lib/auth";

export async function GET(request: Request) { return (await getAuth()).handler(request); }
export const POST = GET;
