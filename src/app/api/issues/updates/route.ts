import { NextResponse } from "next/server";
import {
  fetchOwnedIssues,
  getRedmineContext,
  REDMINE_FOLLOW_UP_FIELD_ID,
  REDMINE_TARGET_USER_NAME,
} from "@/lib/redmine-server";
import { REDMINE_TEAM_GROUP_ID } from "@/lib/redmine";

const CURSOR_OVERLAP_MS = 1_000;

function formatRedmineTimestamp(timestamp: number) {
  return new Date(timestamp).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const sinceParam = searchParams.get("since");
  const sinceTime = sinceParam ? Date.parse(sinceParam) : Number.NaN;

  if (!Number.isFinite(sinceTime)) {
    return NextResponse.json(
      { error: "A valid live-update cursor is required." },
      {
        status: 400,
        headers: { "Cache-Control": "no-store, max-age=0" },
      },
    );
  }

  const requestStartedAt = Date.now();
  const cursorTime = Math.max(
    0,
    Math.min(sinceTime, requestStartedAt) - CURSOR_OVERLAP_MS,
  );
  const cursor = formatRedmineTimestamp(
    Math.floor(cursorTime / 1_000) * 1_000,
  );
  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const context = contextResult.value;
  const filters: Record<string, string>[] = [
    {
      assigned_to_id: String(context.currentUserId),
      status_id: "*",
      updated_on: `>=${cursor}`,
    },
    {
      [`cf_${REDMINE_FOLLOW_UP_FIELD_ID}`]: REDMINE_TARGET_USER_NAME,
      status_id: "*",
      updated_on: `>=${cursor}`,
    },
    {
      assigned_to_id: String(REDMINE_TEAM_GROUP_ID),
      status_id: "*",
      updated_on: `>=${cursor}`,
    },
  ];
  const result = await fetchOwnedIssues(
    context,
    filters,
    request.signal,
    undefined,
    REDMINE_TEAM_GROUP_ID,
  );
  if ("error" in result) return result.error;

  const base = context.baseUrl.toString();
  return NextResponse.json(
    {
      issues: result.value,
      cursor: new Date(requestStartedAt).toISOString(),
      checkedAt: new Date().toISOString(),
      redmineBaseUrl: base.endsWith("/") ? base : `${base}/`,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
