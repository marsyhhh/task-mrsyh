import { NextResponse } from "next/server";
import {
  fetchAllIssues,
  fetchRedmineIssueStatuses,
  getRedmineContext,
  issueIsAssignedToTarget,
} from "@/lib/redmine-server";

const SUMMARY_TIME_ZONE = "Asia/Jakarta";

function getTodayInTimeZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function dateInTimeZone(value: string, timeZone: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = new Map(parts.map(({ type, value: part }) => [type, part]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

export async function GET(request: Request) {
  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const context = contextResult.value;
  const today = getTodayInTimeZone(SUMMARY_TIME_ZONE);
  const date = new Date(`${today}T00:00:00Z`);
  const yesterday = new Date(date.getTime() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const tomorrow = new Date(date.getTime() + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const createdNearToday = `><${yesterday}|${tomorrow}`;
  const issuesResult = await fetchAllIssues(
    context,
    {
      assigned_to_id: String(context.currentUserId),
      status_id: "*",
      created_on: createdNearToday,
    },
    request.signal,
  );
  if ("error" in issuesResult) return issuesResult.error;

  const statusesResult = await fetchRedmineIssueStatuses(
    context,
    request.signal,
  );
  if ("error" in statusesResult) return statusesResult.error;

  const nonOpenStatusIds = new Set(
    statusesResult.value
      .filter((status) => status.is_closed === true)
      .map((status) => status.id),
  );
  const explicitlyClosedStatusIds = new Set(
    statusesResult.value
      .filter(
        (status) => status.name.trim().toLocaleLowerCase("en") === "closed",
      )
      .map((status) => status.id),
  );
  if (explicitlyClosedStatusIds.size === 0) {
    return errorResponse("Redmine did not return a Closed issue status.", 502);
  }

  const issues = issuesResult.value.filter(
    (issue) =>
      issueIsAssignedToTarget(issue, context.currentUserId) &&
      dateInTimeZone(issue.created_on, SUMMARY_TIME_ZONE) === today,
  );
  const closed = issues.filter((issue) =>
    explicitlyClosedStatusIds.has(issue.status.id),
  );
  const openCount = issues.filter(
    (issue) => !nonOpenStatusIds.has(issue.status.id),
  ).length;
  const highPriority = issues.filter((issue) =>
    /urgent|immediate|critical|high/i.test(issue.priority.name),
  );

  return NextResponse.json(
    {
      date: today,
      timeZone: SUMMARY_TIME_ZONE,
      tasksCreatedToday: issues.length,
      openTasks: openCount,
      highPriorityTasks: highPriority.length,
      closedTasks: closed.length,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
