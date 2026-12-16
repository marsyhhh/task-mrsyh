import { NextResponse } from "next/server";
import { isRecord } from "@/lib/redmine";
import {
  fetchRedmineIssue,
  getRedmineContext,
  issueBelongsToTarget,
  redmineEndpoint,
  redmineHttpError,
  requestRedmine,
  REDMINE_WRITE_TIMEOUT_MS,
} from "@/lib/redmine-server";

export async function PATCH(
  request: Request,
  context: RouteContext<"/api/issues/[id]">,
) {
  const { id } = await context.params;
  if (!/^[1-9]\d*$/.test(id)) {
    return NextResponse.json(
      { error: "Issue ID is invalid." },
      { status: 400 },
    );
  }

  const issueId = Number(id);
  if (!Number.isSafeInteger(issueId)) {
    return NextResponse.json(
      { error: "Issue ID is invalid." },
      { status: 400 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (
    !isRecord(payload) ||
    typeof payload.statusId !== "number" ||
    !Number.isSafeInteger(payload.statusId) ||
    payload.statusId <= 0 ||
    (payload.note !== undefined && typeof payload.note !== "string")
  ) {
    return NextResponse.json(
      { error: "Choose a valid status. If provided, the note must be text." },
      { status: 400 },
    );
  }

  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const redmineContext = contextResult.value;
  const issueResult = await fetchRedmineIssue(
    redmineContext,
    issueId,
    request.signal,
  );
  if ("error" in issueResult) return issueResult.error;
  if (!issueBelongsToTarget(issueResult.value, redmineContext.currentUserId)) {
    return NextResponse.json(
      { error: "This issue is not assigned to Marsyah or listed under Follow Up By." },
      { status: 404 },
    );
  }

  const update: { status_id: number; notes?: string } = {
    status_id: payload.statusId,
  };
  if (typeof payload.note === "string" && payload.note.trim()) {
    update.notes = payload.note.trim();
  }

  const result = await requestRedmine(
    redmineEndpoint(redmineContext.baseUrl, `issues/${issueId}.json`),
    redmineContext.apiKey,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        issue: update,
      }),
    },
    REDMINE_WRITE_TIMEOUT_MS,
    request.signal,
  );
  if ("error" in result) return result.error;
  if (!result.value.ok) {
    return redmineHttpError(result.value, redmineContext.apiKey);
  }

  return NextResponse.json(
    { updated: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
