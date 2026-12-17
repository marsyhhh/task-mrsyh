export interface RedmineNamedEntity {
  id: number;
  name: string;
}

export interface RedmineCustomField {
  id: number;
  name: string;
  value: unknown;
}

export const ESTIMATED_COMPLETION_OPTIONS = [
  "15 Menit",
  "30 Menit",
  "45 Menit",
  "1 Jam",
] as const;

export function isValidEstimatedCompletionTime(value: string) {
  return (
    value === "" ||
    ESTIMATED_COMPLETION_OPTIONS.some((option) => option === value)
  );
}

export function isValidSupportPoints(value: string) {
  return (
    value === "" ||
    (/^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)))
  );
}

export interface RedmineIssueStatus {
  id: number;
  name: string;
  is_closed?: boolean;
}

export function isRedmineStatusClosed(status: RedmineIssueStatus) {
  if (typeof status.is_closed === "boolean") return status.is_closed;
  return status.name.normalize("NFC").trim().toLocaleLowerCase("en") === "closed";
}

export interface RedmineIssueStatusesResponse {
  statuses: RedmineIssueStatus[];
}

export type RedmineIssueBucket =
  | "new-task"
  | "ready-to-test"
  | "deploy"
  | "not-completed"
  | "completed"
  | "all";

export type RedmineIssueBucketCounts = Record<RedmineIssueBucket, number>;

export interface RedmineIssue {
  id: number;
  subject: string;
  description?: string | null;
  project: RedmineNamedEntity;
  tracker: RedmineNamedEntity;
  status: RedmineNamedEntity;
  priority: RedmineNamedEntity;
  assigned_to?: RedmineNamedEntity | null;
  custom_fields?: RedmineCustomField[];
  updated_on: string;
  created_on: string;
  due_date?: string | null;
  done_ratio: number;
}

export interface RedmineIssuesResponse {
  issues: RedmineIssue[];
  hasMore: boolean;
  limit: number;
  offset: number;
  redmineBaseUrl: string;
}

export function issueUrl(baseUrl: string, issueId: number) {
  return new URL(`issues/${issueId}`, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).toString();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNamedEntity(value: unknown): value is RedmineNamedEntity {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.name === "string"
  );
}

function isRedmineCustomField(value: unknown): value is RedmineCustomField {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.name === "string"
  );
}

export function isRedmineIssue(value: unknown): value is RedmineIssue {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.subject === "string" &&
    (value.description === undefined ||
      value.description === null ||
      typeof value.description === "string") &&
    isNamedEntity(value.project) &&
    isNamedEntity(value.tracker) &&
    isNamedEntity(value.status) &&
    isNamedEntity(value.priority) &&
    typeof value.updated_on === "string" &&
    typeof value.created_on === "string" &&
    typeof value.done_ratio === "number" &&
    (value.assigned_to === undefined ||
      value.assigned_to === null ||
      isNamedEntity(value.assigned_to)) &&
    (value.custom_fields === undefined ||
      (Array.isArray(value.custom_fields) &&
        value.custom_fields.every(isRedmineCustomField))) &&
    (value.due_date === undefined ||
      value.due_date === null ||
      typeof value.due_date === "string")
  );
}

export function isRedmineIssueStatus(
  value: unknown,
): value is RedmineIssueStatus {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.name === "string" &&
    (value.is_closed === undefined || typeof value.is_closed === "boolean")
  );
}

export function isRedmineIssueStatusesResponse(
  value: unknown,
): value is RedmineIssueStatusesResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.statuses) &&
    value.statuses.every(isRedmineIssueStatus)
  );
}

export function isRedmineIssuesResponse(
  value: unknown,
): value is RedmineIssuesResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.issues) &&
    value.issues.every(isRedmineIssue) &&
    typeof value.hasMore === "boolean" &&
    typeof value.limit === "number" &&
    typeof value.offset === "number" &&
    typeof value.redmineBaseUrl === "string"
  );
}

export function isRedmineIssueBucketCounts(
  value: unknown,
): value is RedmineIssueBucketCounts {
  const buckets: RedmineIssueBucket[] = [
    "new-task",
    "ready-to-test",
    "deploy",
    "not-completed",
    "completed",
    "all",
  ];
  return (
    isRecord(value) &&
    buckets.every(
      (bucket) =>
        typeof value[bucket] === "number" &&
        Number.isSafeInteger(value[bucket]) &&
        value[bucket] >= 0,
    )
  );
}
