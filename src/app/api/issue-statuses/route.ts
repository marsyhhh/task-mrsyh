import { NextResponse } from "next/server";
import {
  fetchRedmineIssueStatuses,
  getRedmineContext,
} from "@/lib/redmine-server";

export async function GET(request: Request) {
  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const result = await fetchRedmineIssueStatuses(
    contextResult.value,
    request.signal,
  );
  if ("error" in result) return result.error;

  return NextResponse.json(
    { statuses: result.value },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
