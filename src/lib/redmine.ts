export interface RedmineNamedEntity {
  id: number;
  name: string;
}

export const REDMINE_TEAM_GROUP_ID = 248;
export const REDMINE_TEAM_GROUP_NAME = "Team PDL Retribusi";

export interface RedmineCustomField {
  id: number;
  name: string;
  value: unknown;
}

export interface RedmineIssueAttachment {
  id: number;
  filename: string;
  filesize?: number;
  content_url?: string;
  description?: string;
  created_on?: string;
  author?: RedmineNamedEntity;
}

export interface RedmineIssueRelation {
  id: number;
  issue_id: number;
  issue_to_id: number;
  relation_type: string;
}

export interface RedmineJournalDetail {
  property: string;
  name: string;
  old_value?: unknown;
  new_value?: unknown;
}

export interface RedmineIssueJournal {
  id: number;
  user: RedmineNamedEntity;
  notes: string;
  created_on: string;
  details?: RedmineJournalDetail[];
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
  author?: RedmineNamedEntity;
  assigned_to?: RedmineNamedEntity | null;
  category?: RedmineNamedEntity | null;
  fixed_version?: RedmineNamedEntity | null;
  start_date?: string | null;
  custom_fields?: RedmineCustomField[];
  attachments?: RedmineIssueAttachment[];
  relations?: RedmineIssueRelation[];
  journals?: RedmineIssueJournal[];
  updated_on: string;
  created_on: string;
  due_date?: string | null;
  estimated_hours?: number | null;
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

function isRedmineIssueAttachment(
  value: unknown,
): value is RedmineIssueAttachment {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.filename === "string" &&
    (value.filesize === undefined || typeof value.filesize === "number") &&
    (value.content_url === undefined ||
      typeof value.content_url === "string") &&
    (value.description === undefined ||
      typeof value.description === "string") &&
    (value.created_on === undefined || typeof value.created_on === "string") &&
    (value.author === undefined || isNamedEntity(value.author))
  );
}

function isRedmineIssueRelation(
  value: unknown,
): value is RedmineIssueRelation {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.issue_id === "number" &&
    typeof value.issue_to_id === "number" &&
    typeof value.relation_type === "string"
  );
}

function isRedmineJournalDetail(
  value: unknown,
): value is RedmineJournalDetail {
  return (
    isRecord(value) &&
    typeof value.property === "string" &&
    typeof value.name === "string"
  );
}

function isRedmineIssueJournal(value: unknown): value is RedmineIssueJournal {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    isNamedEntity(value.user) &&
    typeof value.notes === "string" &&
    typeof value.created_on === "string" &&
    (value.details === undefined ||
      (Array.isArray(value.details) &&
        value.details.every(isRedmineJournalDetail)))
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
    (value.author === undefined || isNamedEntity(value.author)) &&
    (value.assigned_to === undefined ||
      value.assigned_to === null ||
      isNamedEntity(value.assigned_to)) &&
    (value.category === undefined ||
      value.category === null ||
      isNamedEntity(value.category)) &&
    (value.fixed_version === undefined ||
      value.fixed_version === null ||
      isNamedEntity(value.fixed_version)) &&
    (value.start_date === undefined ||
      value.start_date === null ||
      typeof value.start_date === "string") &&
    (value.estimated_hours === undefined ||
      value.estimated_hours === null ||
      (typeof value.estimated_hours === "number" &&
        Number.isFinite(value.estimated_hours))) &&
    (value.custom_fields === undefined ||
      (Array.isArray(value.custom_fields) &&
        value.custom_fields.every(isRedmineCustomField))) &&
    (value.attachments === undefined ||
      (Array.isArray(value.attachments) &&
        value.attachments.every(isRedmineIssueAttachment))) &&
    (value.relations === undefined ||
      (Array.isArray(value.relations) &&
        value.relations.every(isRedmineIssueRelation))) &&
    (value.journals === undefined ||
      (Array.isArray(value.journals) &&
        value.journals.every(isRedmineIssueJournal))) &&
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
