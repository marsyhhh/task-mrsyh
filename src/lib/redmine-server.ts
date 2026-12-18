import "server-only";

import { NextResponse } from "next/server";
import {
  isRecord,
  isRedmineIssue,
  isRedmineIssueStatus,
  isRedmineStatusClosed,
  REDMINE_TEAM_GROUP_ID,
  REDMINE_TEAM_GROUP_NAME,
  type RedmineIssue,
  type RedmineIssueBucket,
  type RedmineIssueStatus,
  type RedmineNamedEntity,
} from "@/lib/redmine";

export const REDMINE_TARGET_USER_NAME = "Marsyah Fajar Muharam";
export const REDMINE_FOLLOW_UP_FIELD_NAME = "Follow Up By";
export const REDMINE_FOLLOW_UP_FIELD_ID = 11;
export const REDMINE_PAGE_SIZE = 100;
const REDMINE_READ_TIMEOUT_MS = 120_000;
export const REDMINE_WRITE_TIMEOUT_MS = 45_000;
const REDMINE_CONTEXT_CACHE_TTL_MS = 5 * 60_000;
const REDMINE_STATUS_CACHE_TTL_MS = 5 * 60_000;

export interface RedmineContext {
  baseUrl: URL;
  apiKey: string;
  currentUserId: number;
  currentUserGroups: RedmineNamedEntity[];
}

export interface RedmineIssueListPage {
  issues: RedmineIssue[];
  totalCount: number;
}

export type RedmineIssuePageListener = (
  filterIndex: number,
  page: RedmineIssueListPage,
  loadedCount: number,
) => void;

export type Result<T> = { value: T } | { error: NextResponse };

let cachedContext:
  | { context: RedmineContext; expiresAt: number }
  | undefined;
let cachedStatuses:
  | { baseUrl: string; statuses: RedmineIssueStatus[]; expiresAt: number }
  | undefined;

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

function isRedmineNamedEntity(value: unknown): value is RedmineNamedEntity {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.name === "string"
  );
}

function isRedmineNamedEntityList(
  value: unknown,
): value is RedmineNamedEntity[] {
  return Array.isArray(value) && value.every(isRedmineNamedEntity);
}

export function normalizeRedmineName(value: string) {
  return value
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en");
}

export function redmineEndpoint(baseUrl: URL, resource: string) {
  const base = baseUrl.toString();
  return new URL(resource, base.endsWith("/") ? baseUrl : `${base}/`);
}

export async function requestRedmine(
  endpoint: URL,
  apiKey: string,
  init: RequestInit = {},
  timeoutMs = REDMINE_READ_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<Result<Response>> {
  const headers = new Headers(init.headers);
  headers.set("X-Redmine-API-Key", apiKey);
  headers.set("Accept", "application/json");

  try {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const requestSignal = signal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;
    return {
      value: await fetch(endpoint, {
        ...init,
        headers,
        cache: "no-store",
        signal: requestSignal,
      }),
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "TimeoutError"
        ? `Redmine did not respond within ${Math.round(timeoutMs / 1000)} seconds. Try again or check the Redmine server.`
        : "Unable to contact Redmine. Check the URL and server connection.";
    return { error: errorResponse(message, 502) };
  }
}

export async function redmineHttpError(
  response: Response,
  sensitiveValue?: string,
) {
  if (response.status === 422) {
    let validationErrors: string[] = [];
    try {
      const payload: unknown = await response.clone().json();
      if (isRecord(payload) && Array.isArray(payload.errors)) {
        validationErrors = payload.errors
          .filter((error): error is string => typeof error === "string")
          .map((error) => {
            const normalizedError = error.replace(
              /[\u0000-\u001f\u007f]+/g,
              " ",
            );
            const redactedError = sensitiveValue
              ? normalizedError.split(sensitiveValue).join("[redacted]")
              : normalizedError;
            return redactedError.trim().slice(0, 240);
          })
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch {
      validationErrors = [];
    }

    const message = validationErrors.length
      ? `Redmine rejected the request: ${validationErrors.join("; ")}`
      : "Redmine rejected the request with HTTP 422. Check the filter values or task workflow.";
    return errorResponse(
      message,
      422,
    );
  }

  const message =
    response.status === 401 || response.status === 403
      ? "Redmine denied access. Check the API key and account permissions."
      : response.status === 404
        ? "The Redmine issue or resource was not found."
        : response.status === 429
          ? "Redmine is rate-limiting requests. Try again shortly."
          : `Redmine returned HTTP ${response.status}.`;
  const status =
    response.status === 429
      ? 429
      : response.status === 404
        ? 404
        : 502;
  return errorResponse(message, status);
}

export async function fetchRedmineJson(
  endpoint: URL,
  apiKey: string,
  signal?: AbortSignal,
): Promise<Result<unknown>> {
  const result = await requestRedmine(endpoint, apiKey, {}, undefined, signal);
  if ("error" in result) return result;
  if (!result.value.ok) {
    return { error: await redmineHttpError(result.value, apiKey) };
  }

  try {
    return { value: await result.value.json() };
  } catch {
    return {
      error: errorResponse("Redmine returned invalid JSON.", 502),
    };
  }
}

export async function getRedmineContext(
  signal?: AbortSignal,
): Promise<Result<RedmineContext>> {
  const configuredUrl = process.env.REDMINE_URL?.trim();
  const apiKey = process.env.REDMINE_API_KEY?.trim();

  if (!configuredUrl || !apiKey) {
    return {
      error: errorResponse(
        "Redmine is not configured. Set REDMINE_URL and REDMINE_API_KEY in the server environment.",
        503,
      ),
    };
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(configuredUrl);
  } catch {
    return { error: errorResponse("REDMINE_URL is not a valid URL.", 500) };
  }

  if (
    !["http:", "https:"].includes(baseUrl.protocol) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    return {
      error: errorResponse(
        "REDMINE_URL must be an HTTP/HTTPS URL without credentials or extra parameters.",
        500,
      ),
    };
  }

  if (
    cachedContext &&
    cachedContext.expiresAt > Date.now() &&
    cachedContext.context.baseUrl.toString() === baseUrl.toString() &&
    cachedContext.context.apiKey === apiKey
  ) {
    return { value: cachedContext.context };
  }

  const currentUserEndpoint = redmineEndpoint(baseUrl, "users/current.json");
  currentUserEndpoint.searchParams.set("include", "groups");
  const userResult = await fetchRedmineJson(
    currentUserEndpoint,
    apiKey,
    signal,
  );
  if ("error" in userResult) return userResult;

  const payload = userResult.value;
  if (
    !isRecord(payload) ||
    !isRecord(payload.user) ||
    typeof payload.user.id !== "number" ||
    typeof payload.user.firstname !== "string" ||
    typeof payload.user.lastname !== "string"
  ) {
    return {
      error: errorResponse(
        "Redmine did not return a valid API user identity.",
        502,
      ),
    };
  }

  let currentUserGroups: RedmineNamedEntity[] = [];
  if (payload.user.groups !== undefined) {
    if (!isRedmineNamedEntityList(payload.user.groups)) {
      return {
        error: errorResponse(
          "Redmine returned invalid API user groups.",
          502,
        ),
      };
    }
    currentUserGroups = payload.user.groups;
  }

  const userName = `${payload.user.firstname} ${payload.user.lastname}`;
  if (normalizeRedmineName(userName) !== normalizeRedmineName(REDMINE_TARGET_USER_NAME)) {
    return {
      error: errorResponse(
        "The Redmine API key must belong to Marsyah Fajar Muharam so other users' issues are not displayed.",
        403,
      ),
    };
  }

  const context: RedmineContext = {
    baseUrl,
    apiKey,
    currentUserId: payload.user.id,
    currentUserGroups,
  };
  cachedContext = {
    context,
    expiresAt: Date.now() + REDMINE_CONTEXT_CACHE_TTL_MS,
  };
  return { value: context };
}

export async function fetchRedmineIssueStatuses(
  context: RedmineContext,
  signal?: AbortSignal,
): Promise<Result<RedmineIssueStatus[]>> {
  const baseUrl = context.baseUrl.toString();
  if (
    cachedStatuses &&
    cachedStatuses.expiresAt > Date.now() &&
    cachedStatuses.baseUrl === baseUrl
  ) {
    return { value: cachedStatuses.statuses };
  }

  const result = await fetchRedmineJson(
    redmineEndpoint(context.baseUrl, "issue_statuses.json"),
    context.apiKey,
    signal,
  );
  if ("error" in result) return result;

  const payload = result.value;
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.issue_statuses) ||
    !payload.issue_statuses.every(isRedmineIssueStatus)
  ) {
    return {
      error: errorResponse(
        "Redmine returned an invalid issue statuses response.",
        502,
      ),
    };
  }

  cachedStatuses = {
    baseUrl,
    statuses: payload.issue_statuses,
    expiresAt: Date.now() + REDMINE_STATUS_CACHE_TTL_MS,
  };
  return { value: payload.issue_statuses };
}

export function getIssueStatusIdsForBucket(
  bucket: RedmineIssueBucket,
  statuses: RedmineIssueStatus[],
): { ids: string[]; missing: string[] } {
  if (bucket === "all") return { ids: ["*"], missing: [] };

  if (bucket === "not-completed") {
    if (statuses.length === 0) {
      return { ids: [], missing: ["issue statuses"] };
    }
    return {
      ids: statuses
        .filter((status) => !isRedmineStatusClosed(status))
        .map((status) => String(status.id)),
      missing: [],
    };
  }

  if (bucket === "completed") {
    const closedStatuses = statuses.filter(isRedmineStatusClosed);
    return {
      ids: closedStatuses.map((status) => String(status.id)),
      missing: closedStatuses.length === 0 ? ["Closed"] : [],
    };
  }

  const statusNameGroups =
    bucket === "new-task"
      ? [["New"], ["In Progress"], ["Pending"]]
      : bucket === "ready-to-test"
        ? [["Ready to test"]]
        : [["Deploy", "Deployed"]];
  const statusesByName = new Map(
    statuses.map((status) => [normalizeRedmineName(status.name), status]),
  );
  const matchingStatuses = statusNameGroups.map((names) =>
    names
      .map((name) => statusesByName.get(normalizeRedmineName(name)))
      .find((status) => status !== undefined),
  );
  const missing = statusNameGroups
    .filter((names, index) => matchingStatuses[index] === undefined)
    .map((names) => names.join(" or "));

  return {
    ids: matchingStatuses.flatMap((status) =>
      status ? [String(status.id)] : [],
    ),
    missing,
  };
}

async function fetchRedmineIssuePage(
  context: RedmineContext,
  filter: Record<string, string>,
  limit: number,
  offset: number,
  signal?: AbortSignal,
): Promise<Result<RedmineIssueListPage>> {
  const endpoint = redmineEndpoint(context.baseUrl, "issues.json");
  for (const [name, value] of Object.entries(filter)) {
    endpoint.searchParams.set(name, value);
  }
  endpoint.searchParams.set("limit", String(Math.min(limit, REDMINE_PAGE_SIZE)));
  endpoint.searchParams.set("offset", String(offset));
  endpoint.searchParams.set("sort", "updated_on:desc,id:desc");

  const result = await fetchRedmineJson(endpoint, context.apiKey, signal);
  if ("error" in result) return result;

  const payload = result.value;
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.issues) ||
    !payload.issues.every(isRedmineIssue) ||
    typeof payload.total_count !== "number" ||
    typeof payload.limit !== "number" ||
    typeof payload.offset !== "number"
  ) {
    return {
      error: errorResponse("Redmine returned an invalid issues response.", 502),
    };
  }

  if (
    payload.offset !== offset ||
    (payload.issues.length === 0 && offset < payload.total_count)
  ) {
    return {
      error: errorResponse("Redmine returned an incomplete issue page.", 502),
    };
  }

  return {
    value: { issues: payload.issues, totalCount: payload.total_count },
  };
}

export async function fetchIssueFilterCount(
  context: RedmineContext,
  filter: Record<string, string>,
  signal?: AbortSignal,
): Promise<Result<number>> {
  const result = await fetchRedmineIssuePage(context, filter, 1, 0, signal);
  if ("error" in result) return result;
  return { value: result.value.totalCount };
}

export async function fetchIssueListPage(
  context: RedmineContext,
  filter: Record<string, string>,
  limit: number,
  offset: number,
  signal?: AbortSignal,
): Promise<Result<RedmineIssueListPage>> {
  const issues: RedmineIssue[] = [];
  const targetCount = offset + limit + 1;
  let totalCount = 0;

  do {
    const requestLimit = Math.min(
      REDMINE_PAGE_SIZE,
      targetCount - issues.length,
    );
    const result = await fetchRedmineIssuePage(
      context,
      filter,
      requestLimit,
      issues.length,
      signal,
    );
    if ("error" in result) return result;
    issues.push(...result.value.issues);
    totalCount = result.value.totalCount;
  } while (issues.length < targetCount && issues.length < totalCount);

  return { value: { issues, totalCount } };
}

export async function fetchAllIssues(
  context: RedmineContext,
  filter: Record<string, string>,
  signal?: AbortSignal,
  onPage?: (page: RedmineIssueListPage, loadedCount: number) => void,
): Promise<Result<RedmineIssue[]>> {
  const issues: RedmineIssue[] = [];
  let totalCount = 0;

  do {
    const result = await fetchRedmineIssuePage(
      context,
      filter,
      REDMINE_PAGE_SIZE,
      issues.length,
      signal,
    );
    if ("error" in result) return result;
    issues.push(...result.value.issues);
    totalCount = result.value.totalCount;
    onPage?.(result.value, issues.length);
  } while (issues.length < totalCount);

  return { value: issues };
}

export async function fetchOwnedIssues(
  context: RedmineContext,
  filters: Record<string, string>[],
  signal?: AbortSignal,
  onPage?: RedmineIssuePageListener,
  teamGroupId?: number,
): Promise<Result<RedmineIssue[]>> {
  const results = await Promise.all(
    filters.map((filter, filterIndex) =>
      fetchAllIssues(context, filter, signal, (page, loadedCount) =>
        onPage?.(filterIndex, page, loadedCount),
      ),
    ),
  );
  const failedResult = results.find(
    (result): result is { error: NextResponse } => "error" in result,
  );
  if (failedResult) return failedResult;

  const issuesById = new Map<number, RedmineIssue>();
  for (const result of results) {
    if ("error" in result) continue;
    for (const issue of result.value) {
      if (!issueBelongsToDashboard(issue, context.currentUserId, teamGroupId)) {
        continue;
      }
      const current = issuesById.get(issue.id);
      if (!current || Date.parse(issue.updated_on) > Date.parse(current.updated_on)) {
        issuesById.set(issue.id, withTeamAssigneeName(issue));
      }
    }
  }
  return { value: Array.from(issuesById.values()) };
}

export async function fetchRedmineIssue(
  context: RedmineContext,
  issueId: number,
  signal?: AbortSignal,
  include: readonly string[] = [],
): Promise<Result<RedmineIssue>> {
  const endpoint = redmineEndpoint(
    context.baseUrl,
    `issues/${issueId}.json`,
  );
  if (include.length > 0) {
    endpoint.searchParams.set("include", include.join(","));
  }
  const result = await fetchRedmineJson(
    endpoint,
    context.apiKey,
    signal,
  );
  if ("error" in result) return result;

  if (!isRecord(result.value) || !isRedmineIssue(result.value.issue)) {
    return {
      error: errorResponse(
        "Redmine returned an invalid issue details response.",
        502,
      ),
    };
  }

  return { value: result.value.issue };
}

export async function fetchRedmineUserName(
  context: RedmineContext,
  userId: number,
  signal?: AbortSignal,
): Promise<Result<string | null>> {
  const result = await requestRedmine(
    redmineEndpoint(context.baseUrl, `users/${userId}.json`),
    context.apiKey,
    {},
    undefined,
    signal,
  );
  if ("error" in result) return result;
  if (result.value.status === 403 || result.value.status === 404) {
    return { value: null };
  }
  if (!result.value.ok) {
    return { error: await redmineHttpError(result.value, context.apiKey) };
  }

  let payload: unknown;
  try {
    payload = await result.value.json();
  } catch {
    return {
      error: errorResponse("Redmine returned invalid user details.", 502),
    };
  }
  if (
    !isRecord(payload) ||
    !isRecord(payload.user) ||
    payload.user.id !== userId ||
    typeof payload.user.firstname !== "string" ||
    typeof payload.user.lastname !== "string"
  ) {
    return {
      error: errorResponse("Redmine returned invalid user details.", 502),
    };
  }

  const fullName = `${payload.user.firstname} ${payload.user.lastname}`.trim();
  return { value: fullName || null };
}

export function issueBelongsToTarget(
  issue: RedmineIssue,
  currentUserId: number,
) {
  return issueIsAssignedToTarget(issue, currentUserId) ||
    issueHasTargetFollowUp(issue);
}

export function issueBelongsToDashboard(
  issue: RedmineIssue,
  currentUserId: number,
  teamGroupId?: number,
) {
  return (
    issueBelongsToTarget(issue, currentUserId) ||
    (teamGroupId !== undefined &&
      issueIsAssignedToTeamGroup(issue, teamGroupId))
  );
}

export function withTeamAssigneeName(issue: RedmineIssue) {
  if (issue.assigned_to?.id !== REDMINE_TEAM_GROUP_ID) return issue;
  return {
    ...issue,
    assigned_to: {
      ...issue.assigned_to,
      name: REDMINE_TEAM_GROUP_NAME,
    },
  };
}

export function issueIsAssignedToTeamGroup(
  issue: RedmineIssue,
  teamGroupId: number,
) {
  return (
    issue.assigned_to?.id === teamGroupId
  );
}

export function issueIsAssignedToTarget(
  issue: RedmineIssue,
  currentUserId: number,
) {
  return (
    issue.assigned_to !== undefined &&
    issue.assigned_to !== null &&
    issue.assigned_to.id === currentUserId &&
    normalizeRedmineName(issue.assigned_to.name) ===
      normalizeRedmineName(REDMINE_TARGET_USER_NAME)
  );
}

function issueHasTargetFollowUp(issue: RedmineIssue) {
  return issue.custom_fields?.some(
    (field) =>
      field.id === REDMINE_FOLLOW_UP_FIELD_ID &&
      normalizeRedmineName(field.name) ===
        normalizeRedmineName(REDMINE_FOLLOW_UP_FIELD_NAME) &&
      typeof field.value === "string" &&
      normalizeRedmineName(field.value) ===
        normalizeRedmineName(REDMINE_TARGET_USER_NAME),
  ) === true;
}
