import { NextResponse } from "next/server";
import type { RedmineIssueBucket, RedmineIssueBucketCounts } from "@/lib/redmine";
import {
  fetchIssueFilterCount,
  fetchRedmineIssueStatuses,
  getIssueStatusIdsForBucket,
  getRedmineContext,
  REDMINE_FOLLOW_UP_FIELD_ID,
  REDMINE_TARGET_USER_NAME,
  type RedmineContext,
} from "@/lib/redmine-server";

const COUNT_CACHE_TTL_MS = 60_000;
const buckets: RedmineIssueBucket[] = [
  "new-task",
  "ready-to-test",
  "deploy",
  "not-completed",
  "completed",
  "all",
];

type CachedCounts = {
  key: string;
  counts: RedmineIssueBucketCounts;
  expiresAt: number;
};

const globalForIssueCounts = globalThis as typeof globalThis & {
  redmineIssueCountsCache?: CachedCounts;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

async function countBucket(
  bucket: RedmineIssueBucket,
  statusIds: string[],
  context: RedmineContext,
  signal: AbortSignal,
) {
  const isNewTask = bucket === "new-task";
  const assigneeFilter = {
    assigned_to_id: String(context.currentUserId),
  };
  const followUpFilter = {
    [`cf_${REDMINE_FOLLOW_UP_FIELD_ID}`]: REDMINE_TARGET_USER_NAME,
  };
  const filtersForStatus = (statusId: string) =>
    isNewTask
      ? [{ ...assigneeFilter, status_id: statusId }]
      : [
          { ...assigneeFilter, status_id: statusId },
          { ...followUpFilter, status_id: statusId },
          {
            ...assigneeFilter,
            ...followUpFilter,
            status_id: statusId,
          },
        ];

  const results = await Promise.all(
    statusIds.flatMap((statusId) =>
      filtersForStatus(statusId).map((filter) =>
        fetchIssueFilterCount(context, filter, signal),
      ),
    ),
  );
  const failedResult = results.find(
    (result): result is { error: NextResponse } => "error" in result,
  );
  if (failedResult) return failedResult;
  const counts = results.map((result) =>
    "value" in result ? result.value : 0,
  );

  let total = 0;
  const requestsPerStatus = isNewTask ? 1 : 3;
  for (let index = 0; index < counts.length; index += requestsPerStatus) {
    const assigneeCount = counts[index];
    if (isNewTask) {
      total += assigneeCount;
      continue;
    }

    const followUpCount = counts[index + 1];
    const overlapCount = counts[index + 2];
    total += assigneeCount + followUpCount - overlapCount;
  }

  return { value: total };
}

export async function GET(request: Request) {
  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;
  const context = contextResult.value;
  const forceRefresh =
    new URL(request.url).searchParams.get("refresh") === "1";
  const key = `${context.baseUrl.toString()}:${context.currentUserId}`;
  const cachedCounts = globalForIssueCounts.redmineIssueCountsCache;
  if (
    !forceRefresh &&
    cachedCounts?.key === key &&
    cachedCounts.expiresAt > Date.now()
  ) {
    return NextResponse.json(
      { counts: cachedCounts.counts },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }

  const statusesResult = await fetchRedmineIssueStatuses(
    context,
    request.signal,
  );
  if ("error" in statusesResult) return statusesResult.error;

  const resolvedBuckets = new Map(
    buckets.map((bucket) => [
      bucket,
      getIssueStatusIdsForBucket(bucket, statusesResult.value),
    ]),
  );
  const invalidBucket = buckets.find(
    (bucket) => resolvedBuckets.get(bucket)?.missing.length,
  );
  if (invalidBucket) {
    const missing = resolvedBuckets.get(invalidBucket)?.missing ?? [];
    return errorResponse(
      `Redmine is missing these statuses: ${missing.join(", ")}.`,
      502,
    );
  }

  const results = await Promise.all(
    buckets.map((bucket) =>
      countBucket(
        bucket,
        resolvedBuckets.get(bucket)?.ids ?? [],
        context,
        request.signal,
      ),
    ),
  );
  const failedResult = results.find(
    (result): result is { error: NextResponse } => "error" in result,
  );
  if (failedResult) return failedResult.error;

  const counts = Object.fromEntries(
    buckets.map((bucket, index) => [
      bucket,
      "value" in results[index] ? results[index].value : 0,
    ]),
  ) as RedmineIssueBucketCounts;
  globalForIssueCounts.redmineIssueCountsCache = {
    key,
    counts,
    expiresAt: Date.now() + COUNT_CACHE_TTL_MS,
  };

  return NextResponse.json(
    { counts },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
