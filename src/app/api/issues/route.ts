import { NextResponse } from "next/server";
import {
  fetchIssueListPage,
  fetchRedmineIssueStatuses,
  getIssueStatusIdsForBucket,
  getRedmineContext,
  issueBelongsToTarget,
  issueIsAssignedToTarget,
  REDMINE_FOLLOW_UP_FIELD_ID,
  REDMINE_TARGET_USER_NAME,
  type RedmineIssueListPage,
} from "@/lib/redmine-server";
import type { RedmineIssue, RedmineIssueBucket } from "@/lib/redmine";

const VALID_BUCKETS = new Set<RedmineIssueBucket>([
  "new-task",
  "ready-to-test",
  "deploy",
  "not-completed",
  "completed",
  "all",
]);
const VALID_PAGE_SIZES = new Set([5, 10, 25, 50, 100]);
const MAX_ISSUE_OFFSET = 5_000;

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

export async function GET(request: Request) {
  const requestStartedAt = Date.now();
  const searchParams = new URL(request.url).searchParams;
  const bucketParam = searchParams.get("bucket") ?? "new-task";
  const pageSize = Number(searchParams.get("pageSize") ?? "25");
  const page = Number(searchParams.get("page") ?? "1");

  if (!VALID_BUCKETS.has(bucketParam as RedmineIssueBucket)) {
    return errorResponse("Choose a valid task tab.", 400);
  }
  if (!VALID_PAGE_SIZES.has(pageSize)) {
    return errorResponse("Page size must be 25, 50, or 100.", 400);
  }
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) {
    return errorResponse("Page number is invalid.", 400);
  }

  const bucket = bucketParam as RedmineIssueBucket;
  const offset = (page - 1) * pageSize;
  if (offset > MAX_ISSUE_OFFSET) {
    return errorResponse("The requested page is outside the supported range.", 400);
  }
  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const context = contextResult.value;
  const statusesResult =
    bucket === "all"
      ? null
      : await fetchRedmineIssueStatuses(context, request.signal);
  if (statusesResult && "error" in statusesResult) {
    return statusesResult.error;
  }
  const resolvedStatuses = getIssueStatusIdsForBucket(
    bucket,
    statusesResult && "value" in statusesResult
      ? statusesResult.value
      : [],
  );
  if (resolvedStatuses.missing.length > 0) {
    return errorResponse(
      `Redmine is missing these statuses: ${resolvedStatuses.missing.join(", ")}.`,
      502,
    );
  }
  const statusIds = resolvedStatuses.ids;

  const assigneeFilter = {
    assigned_to_id: String(context.currentUserId),
  };
  const ownerFilters: Record<string, string>[] =
    bucket === "new-task"
      ? [assigneeFilter]
      : [
          assigneeFilter,
          {
            [`cf_${REDMINE_FOLLOW_UP_FIELD_ID}`]: REDMINE_TARGET_USER_NAME,
          },
        ];
  const resultPages: RedmineIssueListPage[] = [];

  for (const statusId of statusIds) {
    const results = await Promise.all(
      ownerFilters.map((filter) =>
        fetchIssueListPage(
          context,
          { ...filter, status_id: statusId },
          pageSize,
          offset,
          request.signal,
        ),
      ),
    );
    for (const result of results) {
      if ("error" in result) return result.error;
      resultPages.push(result.value);
    }
  }

  const issuesById = new Map<number, RedmineIssue>();
  for (const resultPage of resultPages) {
    for (const issue of resultPage.issues) {
      const belongsToTab =
        bucket === "new-task"
          ? issueIsAssignedToTarget(issue, context.currentUserId)
          : issueBelongsToTarget(issue, context.currentUserId);
      if (!belongsToTab) continue;

      const existing = issuesById.get(issue.id);
      if (
        !existing ||
        Date.parse(issue.updated_on) > Date.parse(existing.updated_on)
      ) {
        issuesById.set(issue.id, issue);
      }
    }
  }

  const sortedIssues = Array.from(issuesById.values()).sort(
    (left, right) =>
      Date.parse(right.updated_on) - Date.parse(left.updated_on) ||
      right.id - left.id,
  );
  const issues = sortedIssues.slice(offset, offset + pageSize);
  const hasMore =
    sortedIssues.length > offset + pageSize ||
    resultPages.some(
      (resultPage) => resultPage.totalCount > resultPage.issues.length,
    );
  const redmineBaseUrl = context.baseUrl.toString().endsWith("/")
    ? context.baseUrl.toString()
    : `${context.baseUrl.toString()}/`;

  return NextResponse.json(
    {
      issues,
      hasMore,
      limit: pageSize,
      offset,
      redmineBaseUrl,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "Server-Timing": `issue-list;dur=${Date.now() - requestStartedAt}`,
      },
    },
  );
}
