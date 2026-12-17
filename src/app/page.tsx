"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  isRecord,
  isRedmineIssue,
  isRedmineIssueStatusesResponse,
  isRedmineStatusClosed,
  issueUrl,
  type RedmineIssueBucket,
  type RedmineIssue,
  type RedmineIssueBucketCounts,
  type RedmineIssueStatus,
} from "@/lib/redmine";

const REDMINE_TARGET_USER_NAME = "Marsyah Fajar Muharam";
const REDMINE_FOLLOW_UP_FIELD_ID = 11;
const SUMMARY_TIME_ZONE = "Asia/Jakarta";
const DEPLOYED_ALLOWED_STATUS_NAMES = [
  "Feedback",
  "Deployed",
  "Closed",
  "Test-Failed",
];
const SUPPORT_POINTS_FIELD_NAME = "Poin Support";
const ESTIMATED_COMPLETION_FIELD_NAME = "Estimasi Waktu Pengerjaan:";
const ESTIMATED_COMPLETION_LABEL = "Estimated Completion Time";
const ESTIMATED_COMPLETION_OPTIONS = [
  "15 menit",
  "30 menit",
  "45 menit",
  "1 jam",
] as const;

type TaskSortColumn =
  | "status"
  | "priority"
  | "start-date"
  | "due-date"
  | "updated";
type TaskSortDirection = "asc" | "desc";
type TaskSortConfig = {
  column: TaskSortColumn;
  direction: TaskSortDirection;
};

type IconName =
  | "grid"
  | "inbox"
  | "bell"
  | "settings"
  | "search"
  | "refresh"
  | "external"
  | "chevron"
  | "check"
  | "clock"
  | "alert"
  | "arrow";

type TrackedSnapshotRequest = {
  controller: AbortController;
  promise: Promise<boolean>;
};

type IssueDetailsRequest = {
  issueId: number;
  controller: AbortController;
};

type IssueSnapshotMessage =
  | {
      type: "start";
      redmineBaseUrl: string;
      statuses: RedmineIssueStatus[];
    }
  | {
      type: "batch";
      filterIndex: number;
      issues: RedmineIssue[];
      loadedCount: number;
      totalCount: number;
    }
  | { type: "complete"; issueCount: number }
  | { type: "error"; message: string };

interface IssueUpdatesResponse {
  issues: RedmineIssue[];
  cursor: string;
  checkedAt: string;
  redmineBaseUrl: string;
}

interface DailySummary {
  date: string;
  tasksCreatedToday: number;
  openTasks: number;
  highPriorityTasks: number;
  closedTasks: number;
}

interface WeekdayTaskCount {
  date: string;
  weekday: string;
  count: number;
}

function isIssueSnapshotMessage(value: unknown): value is IssueSnapshotMessage {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "start") {
    return (
      typeof value.redmineBaseUrl === "string" &&
      isRedmineIssueStatusesResponse({ statuses: value.statuses })
    );
  }
  if (value.type === "batch") {
    return (
      typeof value.filterIndex === "number" &&
      Number.isSafeInteger(value.filterIndex) &&
      (value.filterIndex === 0 || value.filterIndex === 1) &&
      Array.isArray(value.issues) &&
      value.issues.every(isRedmineIssue) &&
      typeof value.loadedCount === "number" &&
      Number.isSafeInteger(value.loadedCount) &&
      typeof value.totalCount === "number" &&
      Number.isSafeInteger(value.totalCount)
    );
  }
  if (value.type === "complete") {
    return (
      typeof value.issueCount === "number" &&
      Number.isSafeInteger(value.issueCount) &&
      value.issueCount >= 0
    );
  }
  return value.type === "error" && typeof value.message === "string";
}

function isIssueUpdatesResponse(value: unknown): value is IssueUpdatesResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.issues) &&
    value.issues.every(isRedmineIssue) &&
    typeof value.cursor === "string" &&
    Number.isFinite(Date.parse(value.cursor)) &&
    typeof value.checkedAt === "string" &&
    Number.isFinite(Date.parse(value.checkedAt)) &&
    typeof value.redmineBaseUrl === "string"
  );
}

function sortIssues(issues: RedmineIssue[]) {
  return issues.sort(
    (left, right) =>
      Date.parse(right.updated_on) - Date.parse(left.updated_on) ||
      right.id - left.id,
  );
}

function mergeIssues(
  existingIssues: RedmineIssue[],
  incomingIssues: RedmineIssue[],
) {
  const issuesById = new Map(existingIssues.map((issue) => [issue.id, issue]));
  for (const issue of incomingIssues) {
    const current = issuesById.get(issue.id);
    if (
      !current ||
      Date.parse(issue.updated_on) >= Date.parse(current.updated_on)
    ) {
      issuesById.set(issue.id, issue);
    }
  }
  return sortIssues(Array.from(issuesById.values()));
}

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.7,
  };

  const icons: Record<IconName, ReactNode> = {
    grid: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    inbox: (
      <>
        <path d="M4 5.5h16l1.5 9v4a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18.5v-4L4 5.5Z" />
        <path d="M2.8 14.5h5.1l1.4 2h5.4l1.4-2h5.1" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m19.4 15 .1.1 1.2.9-1.2 2-1.4-.5a8 8 0 0 1-1.7 1l-.2 1.5h-2.4l-.3-1.5a8 8 0 0 1-1.8-1l-1.3.5-1.2-2 1.2-.9a7 7 0 0 1 0-2l-1.2-.9 1.2-2 1.4.5a8 8 0 0 1 1.7-1l.2-1.5h2.4l.3 1.5a8 8 0 0 1 1.8 1l1.3-.5 1.2 2-1.2.9a7 7 0 0 1 0 1.9Z" />
      </>
    ),
    search: (
      <>
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    refresh: (
      <>
        <path d="M20 7v5h-5" />
        <path d="M4.8 9A7.5 7.5 0 0 1 18 6l2 1" />
        <path d="M4 17v-5h5" />
        <path d="M19.2 15A7.5 7.5 0 0 1 6 18l-2-1" />
      </>
    ),
    external: (
      <>
        <path d="M14 4h6v6" />
        <path d="m20 4-9 9" />
        <path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
      </>
    ),
    chevron: <path d="m9 18 6-6-6-6" />,
    check: <path d="m5 12 4 4L19 6" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    alert: (
      <>
        <path d="m10.3 4.3-7 12.1A2 2 0 0 0 5 19.5h14a2 2 0 0 0 1.7-3.1l-7-12.1a2 2 0 0 0-3.4 0Z" />
        <path d="M12 9v4" />
        <path d="M12 16.5h.01" />
      </>
    ),
    arrow: (
      <>
        <path d="M7 17 17 7" />
        <path d="M7 7h10v10" />
      </>
    ),
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...common}
    >
      {icons[name]}
    </svg>
  );
}

function issueIsAssignedToTarget(issue: RedmineIssue) {
  return (
    issue.assigned_to?.name.trim().toLocaleLowerCase("en") ===
    REDMINE_TARGET_USER_NAME.toLocaleLowerCase("en")
  );
}

function issueIsOwnedByTarget(issue: RedmineIssue) {
  return (
    issueIsAssignedToTarget(issue) ||
    issue.custom_fields?.some(
      (field) =>
        field.id === REDMINE_FOLLOW_UP_FIELD_ID &&
        typeof field.value === "string" &&
        field.value.trim().toLocaleLowerCase("en") ===
          REDMINE_TARGET_USER_NAME.toLocaleLowerCase("en"),
    ) === true
  );
}

function issueStatusIsClosed(
  issue: RedmineIssue,
  statuses: RedmineIssueStatus[],
) {
  const status = statuses.find(({ id }) => id === issue.status.id);
  return status
    ? isRedmineStatusClosed(status)
    : issue.status.name.trim().toLocaleLowerCase("en") === "closed";
}

function normalizedStatusName(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en");
}

function isCurrentlyDeployed(issue: RedmineIssue) {
  return normalizedStatusName(issue.status.name) === "deployed";
}

function getStatusOptionsForIssue(
  issue: RedmineIssue,
  statuses: RedmineIssueStatus[],
) {
  if (!isCurrentlyDeployed(issue)) return statuses;

  return statuses.filter((status) =>
    DEPLOYED_ALLOWED_STATUS_NAMES.some(
      (name) =>
        normalizedStatusName(status.name) === normalizedStatusName(name),
    ),
  );
}

function getMissingDeployedStatusNames(statuses: RedmineIssueStatus[]) {
  const availableNames = new Set(
    statuses.map((status) => normalizedStatusName(status.name)),
  );
  return DEPLOYED_ALLOWED_STATUS_NAMES.filter(
    (name) => !availableNames.has(normalizedStatusName(name)),
  );
}

function issueMatchesBucket(
  issue: RedmineIssue,
  bucket: RedmineIssueBucket,
  statuses: RedmineIssueStatus[],
) {
  const status = issue.status.name.trim().toLocaleLowerCase("en");
  if (bucket === "new-task") {
    return (
      issueIsAssignedToTarget(issue) &&
      ["new", "in progress", "pending"].includes(status)
    );
  }
  if (bucket === "ready-to-test") return status === "ready to test";
  if (bucket === "deploy") return ["deploy", "deployed"].includes(status);
  if (bucket === "not-completed") {
    return issueIsOwnedByTarget(issue) && !issueStatusIsClosed(issue, statuses);
  }
  if (bucket === "completed") return issueStatusIsClosed(issue, statuses);
  return issueIsOwnedByTarget(issue);
}

function getEnteredNotificationBucket(
  issue: RedmineIssue,
  previousIssue: RedmineIssue | undefined,
): "new-task" | "ready-to-test" | "deploy" | null {
  const previous = previousIssue
    ? normalizedStatusName(previousIssue.status.name)
    : "";
  const current = normalizedStatusName(issue.status.name);

  if (
    issueMatchesBucket(issue, "new-task", []) &&
    (!previousIssue || !issueMatchesBucket(previousIssue, "new-task", []))
  ) {
    return "new-task";
  }
  if (
    current === "ready to test" &&
    (!previousIssue || previous !== "ready to test")
  ) {
    return "ready-to-test";
  }
  const wasDeploy = ["deploy", "deployed"].includes(previous);
  const isDeploy = ["deploy", "deployed"].includes(current);
  if (isDeploy && (!previousIssue || !wasDeploy)) return "deploy";
  return null;
}

function showTaskNotification(
  category: "new-task" | "ready-to-test" | "deploy",
  issue: RedmineIssue,
  baseUrl: string,
) {
  const title =
    category === "new-task"
      ? `New task #${issue.id}`
      : category === "ready-to-test"
        ? `Ready to test #${issue.id}`
        : `Deploy task #${issue.id}`;
  const notification = new Notification(title, {
    body: `${issue.subject} · ${issue.status.name}`,
    tag: `redmine-${category}-${issue.id}`,
  });
  notification.onclick = () => {
    window.focus();
    window.open(issueUrl(baseUrl, issue.id), "_blank", "noopener");
    notification.close();
  };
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

function getIssueBucketCounts(
  issues: RedmineIssue[],
  statuses: RedmineIssueStatus[],
): RedmineIssueBucketCounts {
  return {
    "new-task": issues.filter((issue) =>
      issueMatchesBucket(issue, "new-task", statuses),
    ).length,
    "ready-to-test": issues.filter((issue) =>
      issueMatchesBucket(issue, "ready-to-test", statuses),
    ).length,
    deploy: issues.filter((issue) =>
      issueMatchesBucket(issue, "deploy", statuses),
    ).length,
    "not-completed": issues.filter((issue) =>
      issueMatchesBucket(issue, "not-completed", statuses),
    ).length,
    completed: issues.filter((issue) =>
      issueMatchesBucket(issue, "completed", statuses),
    ).length,
    all: issues.filter((issue) => issueMatchesBucket(issue, "all", statuses))
      .length,
  };
}

function buildDailySummary(
  issues: RedmineIssue[],
  statuses: RedmineIssueStatus[],
): DailySummary | null {
  const today = dateInTimeZone(new Date().toISOString(), SUMMARY_TIME_ZONE);
  const nonOpenStatusIds = new Set(
    statuses
      .filter((status) => status.is_closed === true)
      .map((status) => status.id),
  );
  const closedStatusIds = new Set(
    statuses
      .filter(
        (status) => status.name.trim().toLocaleLowerCase("en") === "closed",
      )
      .map((status) => status.id),
  );
  if (closedStatusIds.size === 0) return null;

  const todaysIssues = issues.filter(
    (issue) =>
      issueIsAssignedToTarget(issue) &&
      dateInTimeZone(issue.created_on, SUMMARY_TIME_ZONE) === today,
  );
  return {
    date: today,
    tasksCreatedToday: todaysIssues.length,
    openTasks: todaysIssues.filter(
      (issue) => !nonOpenStatusIds.has(issue.status.id),
    ).length,
    highPriorityTasks: todaysIssues.filter((issue) =>
      /urgent|immediate|critical|high/i.test(issue.priority.name),
    ).length,
    closedTasks: todaysIssues.filter((issue) =>
      closedStatusIds.has(issue.status.id),
    ).length,
  };
}

function addDaysToDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getWeekStartDateKey(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return addDaysToDateKey(dateKey, -daysSinceMonday);
}

function getCurrentJakartaWeekStart() {
  return getWeekStartDateKey(
    dateInTimeZone(new Date().toISOString(), SUMMARY_TIME_ZONE),
  );
}

function getAvailableWeekStarts(
  assignedIssues: RedmineIssue[],
  currentWeekStart: string,
) {
  if (!currentWeekStart) return [];

  const createdDates = assignedIssues
    .map((issue) => dateInTimeZone(issue.created_on, SUMMARY_TIME_ZONE))
    .filter(Boolean);
  const earliestDate = createdDates.sort()[0];
  const earliestWeekStart = earliestDate
    ? getWeekStartDateKey(earliestDate)
    : currentWeekStart;
  const oldestWeekStart =
    earliestWeekStart > currentWeekStart ? currentWeekStart : earliestWeekStart;
  const weekStarts: string[] = [];

  for (
    let weekStart = currentWeekStart;
    weekStart >= oldestWeekStart;
    weekStart = addDaysToDateKey(weekStart, -7)
  ) {
    weekStarts.push(weekStart);
  }

  return weekStarts;
}

function buildWeeklyTaskCounts(
  assignedIssues: RedmineIssue[],
  weekStart: string,
): WeekdayTaskCount[] {
  const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const dates = weekdays.map((_, index) => addDaysToDateKey(weekStart, index));
  const counts = new Map(dates.map((date) => [date, 0]));

  for (const issue of assignedIssues) {
    const createdDate = dateInTimeZone(issue.created_on, SUMMARY_TIME_ZONE);
    if (counts.has(createdDate)) {
      counts.set(createdDate, (counts.get(createdDate) ?? 0) + 1);
    }
  }

  return dates.map((date, index) => ({
    date,
    weekday: weekdays[index],
    count: counts.get(date) ?? 0,
  }));
}

function formatWeekRange(weekStart: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const monday = new Date(`${weekStart}T00:00:00.000Z`);
  const friday = new Date(`${addDaysToDateKey(weekStart, 4)}T00:00:00.000Z`);
  return `${formatter.format(monday)} – ${formatter.format(friday)}`;
}

function formatWeekdayDate(dateKey: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${dateKey}T00:00:00.000Z`));
}

function getWeeklyChartGeometry(counts: WeekdayTaskCount[]) {
  const width = 720;
  const left = 52;
  const right = 28;
  const top = 24;
  const bottom = 190;
  const maximum = Math.max(1, ...counts.map(({ count }) => count));
  const tickValues = Array.from(
    new Set([0, Math.ceil(maximum / 2), maximum]),
  ).sort((leftValue, rightValue) => leftValue - rightValue);
  const getY = (value: number) =>
    top + ((maximum - value) / maximum) * (bottom - top);
  const points = counts.map((item, index) => ({
    ...item,
    x: left + (index * (width - left - right)) / (counts.length - 1),
    y: getY(item.count),
  }));

  return {
    points,
    tickValues: tickValues.map((value) => ({ value, y: getY(value) })),
    polyline: points.map(({ x, y }) => `${x},${y}`).join(" "),
  };
}

function millisecondsUntilJakartaMidnight() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SUMMARY_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  const nextUtcDate = Date.UTC(
    Number(values.get("year")),
    Number(values.get("month")) - 1,
    Number(values.get("day")) + 1,
  );
  const jakartaOffset = 7 * 60 * 60 * 1000;
  return Math.max(nextUtcDate - jakartaOffset - Date.now(), 1_000);
}

function priorityTone(priority: string) {
  if (/urgent|immediate|critical/i.test(priority)) return "urgent";
  if (/high/i.test(priority)) return "high";
  if (/low/i.test(priority)) return "low";
  return "normal";
}

function statusTone(status: string) {
  if (/^closed$/i.test(status.trim())) return "complete";
  if (/progress|deploy/i.test(status)) return "progress";
  if (/feedback|review|ready to test|testing/i.test(status)) return "feedback";
  return "open";
}

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  const elapsed = date.getTime() - Date.now();
  const minutes = 60_000;
  const hours = 60 * minutes;
  const days = 24 * hours;
  const unit =
    Math.abs(elapsed) < hours
      ? ["minute", minutes]
      : Math.abs(elapsed) < days
        ? ["hour", hours]
        : ["day", days];
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  return formatter.format(
    Math.round(elapsed / Number(unit[1])),
    unit[0] as Intl.RelativeTimeFormatUnit,
  );
}

function formatDate(value: string) {
  if (!value) return "—";
  const dateKey = value.slice(0, 10);
  const date = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
  }).format(date);
}

function normalizeCustomFieldName(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/:\s*$/, "")
    .trim()
    .toLocaleLowerCase("en");
}

function getIssueCustomFieldValue(issue: RedmineIssue, fieldName: string) {
  const matchingFields =
    issue.custom_fields?.filter(
      (field) =>
        normalizeCustomFieldName(field.name) ===
        normalizeCustomFieldName(fieldName),
    ) ?? [];
  if (matchingFields.length !== 1) return "";

  const value = matchingFields[0].value;
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "";
}

function hasIssueCustomField(issue: RedmineIssue, fieldName: string) {
  return (
    issue.custom_fields?.filter(
      (field) =>
        normalizeCustomFieldName(field.name) ===
        normalizeCustomFieldName(fieldName),
    ).length === 1
  );
}

function sortTaskIssues(
  issues: RedmineIssue[],
  { column, direction }: TaskSortConfig,
) {
  const multiplier = direction === "asc" ? 1 : -1;
  return [...issues].sort((left, right) => {
    let comparison: number;
    if (column === "status") {
      comparison = left.status.name.localeCompare(right.status.name, undefined, {
        sensitivity: "base",
      });
    } else if (column === "priority") {
      comparison = left.priority.name.localeCompare(
        right.priority.name,
        undefined,
        { sensitivity: "base" },
      );
    } else {
      const leftValue =
        column === "start-date"
          ? left.created_on
          : column === "due-date"
            ? left.due_date
            : left.updated_on;
      const rightValue =
        column === "start-date"
          ? right.created_on
          : column === "due-date"
            ? right.due_date
            : right.updated_on;
      const leftTimestamp =
        leftValue && Number.isFinite(Date.parse(leftValue))
          ? Date.parse(leftValue)
          : null;
      const rightTimestamp =
        rightValue && Number.isFinite(Date.parse(rightValue))
          ? Date.parse(rightValue)
          : null;
      if (leftTimestamp === null || rightTimestamp === null) {
        if (leftTimestamp === rightTimestamp) return left.id - right.id;
        return leftTimestamp === null ? 1 : -1;
      }
      comparison = leftTimestamp - rightTimestamp;
    }

    return comparison === 0
      ? left.id - right.id
      : comparison * multiplier;
  });
}

export default function Home() {
  const [allIssues, setAllIssues] = useState<RedmineIssue[]>([]);
  const [redmineBaseUrl, setRedmineBaseUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [liveError, setLiveError] = useState("");
  const [bucket, setBucket] = useState<RedmineIssueBucket>("new-task");
  const [taskSearch, setTaskSearch] = useState("");
  const [pageSize, setPageSize] = useState(5);
  const [page, setPage] = useState(1);
  const [snapshotComplete, setSnapshotComplete] = useState(false);
  const [issueCounts, setIssueCounts] =
    useState<RedmineIssueBucketCounts | null>(null);
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [summaryError, setSummaryError] = useState("");
  const [currentWeekStart, setCurrentWeekStart] = useState("");
  const [selectedWeekStart, setSelectedWeekStart] = useState("");
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >("default");
  const [notificationPermissionChecked, setNotificationPermissionChecked] =
    useState(false);
  const [notificationPermissionError, setNotificationPermissionError] =
    useState("");
  const [liveConnection, setLiveConnection] = useState<
    "connecting" | "connected" | "reconnecting"
  >("connecting");
  const [lastUpdated, setLastUpdated] = useState("");
  const [lastSuccessfulCheck, setLastSuccessfulCheck] = useState("");
  const [expandedIssueId, setExpandedIssueId] = useState<number | null>(null);
  const [statusOptions, setStatusOptions] = useState<
    RedmineIssueStatus[] | null
  >(null);
  const [statusOptionsLoading, setStatusOptionsLoading] = useState(false);
  const [statusOptionsError, setStatusOptionsError] = useState("");
  const [issueDetailsLoading, setIssueDetailsLoading] = useState(false);
  const [issueDetailsError, setIssueDetailsError] = useState("");
  const [selectedStatusId, setSelectedStatusId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [supportPoints, setSupportPoints] = useState("");
  const [estimatedCompletionTime, setEstimatedCompletionTime] = useState("");
  const [sortConfig, setSortConfig] = useState<TaskSortConfig | null>({
    column: "updated",
    direction: "desc",
  });
  const [savingIssueId, setSavingIssueId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const taskDialogRef = useRef<HTMLDialogElement | null>(null);
  const detailTriggerRef = useRef<HTMLButtonElement | null>(null);
  const snapshotRequest = useRef<TrackedSnapshotRequest | null>(null);
  const snapshotBuilding = useRef<Map<number, RedmineIssue> | null>(null);
  const livePollController = useRef<AbortController | null>(null);
  const liveCursor = useRef<string | null>(null);
  const statusRequest = useRef<Promise<RedmineIssueStatus[]> | null>(null);
  const issueDetailsRequest = useRef<IssueDetailsRequest | null>(null);
  const allIssuesRef = useRef(allIssues);
  const snapshotCompleteRef = useRef(snapshotComplete);
  const statusOptionsRef = useRef(statusOptions);
  const notificationPermissionRef = useRef(notificationPermission);

  useEffect(() => {
    allIssuesRef.current = allIssues;
    snapshotCompleteRef.current = snapshotComplete;
    statusOptionsRef.current = statusOptions;
    notificationPermissionRef.current = notificationPermission;
  }, [allIssues, notificationPermission, snapshotComplete, statusOptions]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!("Notification" in window)) {
        setNotificationPermission("unsupported");
      } else {
        setNotificationPermission(Notification.permission);
      }
      setNotificationPermissionChecked(true);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(
    () => () => {
      issueDetailsRequest.current?.controller.abort();
    },
    [],
  );

  const fetchSnapshot = useCallback(
    (manualRefresh = false): Promise<boolean> => {
      const currentRequest = snapshotRequest.current;
      if (currentRequest && !currentRequest.controller.signal.aborted) {
        if (!manualRefresh) return currentRequest.promise;
        currentRequest.controller.abort();
      }

      const controller = new AbortController();
      const previousSnapshotComplete = snapshotCompleteRef.current;
      const buildingIssues = new Map<number, RedmineIssue>();
      snapshotBuilding.current = buildingIssues;
      setError("");
      setSnapshotComplete(previousSnapshotComplete);
      if (allIssuesRef.current.length === 0) {
        setLoading(true);
        setRefreshing(false);
        setIssueCounts(null);
        setDailySummary(null);
      } else {
        setRefreshing(true);
      }

      const request = (async () => {
        try {
          const response = await fetch("/api/issues/snapshot", {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!response.ok) {
            const payload: unknown = await response.json();
            const message =
              isRecord(payload) && typeof payload.error === "string"
                ? payload.error
                : "The task snapshot could not be loaded.";
            throw new Error(message);
          }
          if (!response.body) {
            throw new Error("The task snapshot stream is unavailable.");
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let receivedStart = false;
          let receivedComplete = false;

          const processLine = (line: string) => {
            if (!line.trim()) return;
            let payload: unknown;
            try {
              payload = JSON.parse(line);
            } catch {
              throw new Error("The task snapshot returned invalid JSON.");
            }
            if (!isIssueSnapshotMessage(payload)) {
              throw new Error("The task snapshot returned invalid data.");
            }

            if (payload.type === "start") {
              receivedStart = true;
              setRedmineBaseUrl(payload.redmineBaseUrl);
              statusOptionsRef.current = payload.statuses;
              setStatusOptions(payload.statuses);
              return;
            }
            if (payload.type === "batch") {
              if (!receivedStart) {
                throw new Error("The task snapshot started without metadata.");
              }
              for (const issue of payload.issues) {
                const current = buildingIssues.get(issue.id);
                if (
                  !current ||
                  Date.parse(issue.updated_on) >= Date.parse(current.updated_on)
                ) {
                  buildingIssues.set(issue.id, issue);
                }
              }
              allIssuesRef.current = mergeIssues(
                allIssuesRef.current,
                payload.issues,
              );
              setAllIssues(allIssuesRef.current);
              return;
            }
            if (payload.type === "error") {
              throw new Error(payload.message);
            }
            if (!receivedStart) {
              throw new Error("The task snapshot ended without metadata.");
            }
            receivedComplete = true;
          };

          while (true) {
            const { done, value } = await reader.read();
            buffer += decoder.decode(value, { stream: !done });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) processLine(line);
            if (done) break;
          }
          if (buffer.trim()) processLine(buffer);
          if (!receivedComplete) {
            throw new Error("The task snapshot ended before it was complete.");
          }

          const completeIssues = sortIssues(
            Array.from(buildingIssues.values()),
          );
          allIssuesRef.current = completeIssues;
          setAllIssues(completeIssues);
          setIssueCounts(
            getIssueBucketCounts(
              completeIssues,
              statusOptionsRef.current ?? [],
            ),
          );
          const summary = buildDailySummary(
            completeIssues,
            statusOptionsRef.current ?? [],
          );
          setDailySummary(summary);
          setSummaryError(
            summary ? "" : "Redmine did not return a Closed issue status.",
          );
          if (!liveCursor.current) {
            liveCursor.current = new Date().toISOString();
          }
          setSnapshotComplete(true);
          snapshotCompleteRef.current = true;
          setLastUpdated(new Date().toISOString());
          setError("");
          return true;
        } catch (caught) {
          if (controller.signal.aborted) return false;
          setError(
            caught instanceof Error
              ? caught.message
              : "An error occurred while loading tasks.",
          );
          if (previousSnapshotComplete) {
            const currentIssues = allIssuesRef.current;
            setIssueCounts(
              getIssueBucketCounts(
                currentIssues,
                statusOptionsRef.current ?? [],
              ),
            );
            const summary = buildDailySummary(
              currentIssues,
              statusOptionsRef.current ?? [],
            );
            setDailySummary(summary);
            setSummaryError(
              summary ? "" : "Redmine did not return a Closed issue status.",
            );
          }
          return false;
        } finally {
          if (snapshotBuilding.current === buildingIssues) {
            snapshotBuilding.current = null;
          }
          if (snapshotRequest.current?.controller === controller) {
            snapshotRequest.current = null;
            setLoading(false);
            setRefreshing(false);
          }
        }
      })();

      snapshotRequest.current = { controller, promise: request };
      return request;
    },
    [],
  );

  useEffect(() => {
    void fetchSnapshot();
    return () => snapshotRequest.current?.controller.abort();
  }, [fetchSnapshot]);

  useEffect(() => {
    let timer: number;
    const initialWeekTimer = window.setTimeout(
      () => setCurrentWeekStart(getCurrentJakartaWeekStart()),
      0,
    );
    const scheduleNextDay = () => {
      timer = window.setTimeout(() => {
        setCurrentWeekStart(getCurrentJakartaWeekStart());
        if (snapshotCompleteRef.current) {
          const summary = buildDailySummary(
            allIssuesRef.current,
            statusOptionsRef.current ?? [],
          );
          setDailySummary(summary);
          setSummaryError(
            summary ? "" : "Redmine did not return a Closed issue status.",
          );
        }
        scheduleNextDay();
      }, millisecondsUntilJakartaMidnight());
    };
    scheduleNextDay();
    return () => {
      window.clearTimeout(initialWeekTimer);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!snapshotComplete) return;

    const POLL_INTERVAL_MS = 60_000;
    const RETRY_INTERVAL_MS = 15_000;
    const REQUEST_TIMEOUT_MS = 45_000;
    let active = true;
    let inFlight = false;
    let pollTimer: number | null = null;
    let requestTimeout: number | null = null;

    const schedulePoll = (delay: number) => {
      if (!active) return;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      pollTimer = window.setTimeout(() => {
        pollTimer = null;
        void pollForIssueChanges();
      }, delay);
    };

    const pollForIssueChanges = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      livePollController.current = controller;
      let failed = false;
      requestTimeout = window.setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS,
      );

      try {
        const since = liveCursor.current ?? new Date().toISOString();
        const response = await fetch(
          `/api/issues/updates?since=${encodeURIComponent(since)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const responseText = await response.text();
        let payload: unknown;
        try {
          payload = JSON.parse(responseText);
        } catch {
          if (!response.ok) {
            throw new Error(
              `The live-update request failed with HTTP ${response.status}.`,
            );
          }
          throw new Error("Redmine returned invalid live-update data.");
        }

        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : `The live-update request failed with HTTP ${response.status}.`;
          throw new Error(message);
        }
        if (!isIssueUpdatesResponse(payload)) {
          throw new Error("Redmine returned invalid live-update data.");
        }
        if (!active) return;

        const knownIssues = new Map(
          allIssuesRef.current.map((issue) => [issue.id, issue]),
        );
        const enteredCategories = payload.issues.flatMap((issue) => {
          const category = getEnteredNotificationBucket(
            issue,
            knownIssues.get(issue.id),
          );
          return category ? [{ issue, category }] : [];
        });
        const hasNewTaskData = payload.issues.some((issue) => {
          const previousIssue = knownIssues.get(issue.id);
          return (
            !previousIssue || previousIssue.updated_on !== issue.updated_on
          );
        });
        const nextIssues = mergeIssues(allIssuesRef.current, payload.issues);
        liveCursor.current = payload.cursor;
        allIssuesRef.current = nextIssues;
        setAllIssues(nextIssues);
        setRedmineBaseUrl(payload.redmineBaseUrl);
        setLiveConnection("connected");
        setLiveError("");
        setLastSuccessfulCheck(payload.checkedAt);

        if (hasNewTaskData || enteredCategories.length > 0) {
          setLastUpdated(payload.checkedAt);
        }
        if (snapshotCompleteRef.current) {
          const statuses = statusOptionsRef.current ?? [];
          setIssueCounts(getIssueBucketCounts(nextIssues, statuses));
          const summary = buildDailySummary(nextIssues, statuses);
          setDailySummary(summary);
          setSummaryError(
            summary ? "" : "Redmine did not return a Closed issue status.",
          );
        }

        if (
          notificationPermissionRef.current === "granted" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          for (const { issue, category } of enteredCategories) {
            try {
              showTaskNotification(category, issue, payload.redmineBaseUrl);
            } catch {
              const permission = Notification.permission;
              setNotificationPermission(permission);
              notificationPermissionRef.current = permission;
              setNotificationPermissionError(
                "The browser could not display a desktop notification. Check browser and operating-system notification settings.",
              );
              break;
            }
          }
        }
      } catch (caught) {
        if (!active) return;
        failed = true;
        setLiveConnection("reconnecting");
        setLiveError(
          controller.signal.aborted
            ? `Live update check timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. Retrying automatically.`
            : caught instanceof Error
              ? `Live update check failed: ${caught.message} Retrying automatically.`
              : "Live update check failed. Retrying automatically.",
        );
      } finally {
        if (requestTimeout !== null) {
          window.clearTimeout(requestTimeout);
          requestTimeout = null;
        }
        if (livePollController.current === controller) {
          livePollController.current = null;
        }
        inFlight = false;
        schedulePoll(failed ? RETRY_INTERVAL_MS : POLL_INTERVAL_MS);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if ("Notification" in window) {
          const permission = Notification.permission;
          setNotificationPermission(permission);
          notificationPermissionRef.current = permission;
        }
        if (pollTimer !== null) {
          window.clearTimeout(pollTimer);
          pollTimer = null;
        }
        void pollForIssueChanges();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    void pollForIssueChanges();

    return () => {
      active = false;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (requestTimeout !== null) window.clearTimeout(requestTimeout);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      livePollController.current?.abort();
      livePollController.current = null;
    };
  }, [snapshotComplete]);

  const bucketIssues = useMemo(
    () =>
      sortIssues(
        allIssues.filter((issue) =>
          issueMatchesBucket(issue, bucket, statusOptions ?? []),
        ),
      ),
    [allIssues, bucket, statusOptions],
  );
  const normalizedTaskSearch = taskSearch.trim().toLocaleLowerCase("en");
  const searchedIssues = useMemo(() => {
    if (!normalizedTaskSearch) return bucketIssues;
    return bucketIssues.filter((issue) =>
      [
        String(issue.id),
        issue.subject,
        issue.project.name,
        issue.tracker.name,
        issue.status.name,
        issue.priority.name,
      ].some((value) =>
        value.toLocaleLowerCase("en").includes(normalizedTaskSearch),
      ),
    );
  }, [bucketIssues, normalizedTaskSearch]);
  const sortedIssues = useMemo(
    () =>
      sortConfig ? sortTaskIssues(searchedIssues, sortConfig) : searchedIssues,
    [searchedIssues, sortConfig],
  );
  const lastPage = Math.max(1, Math.ceil(searchedIssues.length / pageSize));
  const currentPage = Math.min(page, lastPage);
  const issues = useMemo(
    () =>
      sortedIssues.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize,
      ),
    [sortedIssues, currentPage, pageSize],
  );
  const expandedIssue =
    expandedIssueId === null
      ? null
      : (allIssues.find(({ id }) => id === expandedIssueId) ?? null);
  const expandedIssueStatusOptions = expandedIssue
    ? getStatusOptionsForIssue(expandedIssue, statusOptions ?? [])
    : [];
  const missingDeployedStatusNames =
    expandedIssue &&
    isCurrentlyDeployed(expandedIssue) &&
    statusOptions
      ? getMissingDeployedStatusNames(statusOptions)
      : [];
  const selectedStatusIsAvailable = expandedIssueStatusOptions.some(
    (status) => status.id === (selectedStatusId ?? expandedIssue?.status.id),
  );
  const hasSupportPointsField = expandedIssue
    ? hasIssueCustomField(expandedIssue, SUPPORT_POINTS_FIELD_NAME)
    : false;
  const hasEstimatedCompletionField = expandedIssue
    ? hasIssueCustomField(expandedIssue, ESTIMATED_COMPLETION_FIELD_NAME)
    : false;
  const hasCurrentEstimatedCompletionOption =
    ESTIMATED_COMPLETION_OPTIONS.some(
      (option) => option === estimatedCompletionTime,
    );
  const missingCustomFieldNames = [
    ...(!hasSupportPointsField ? [SUPPORT_POINTS_FIELD_NAME] : []),
    ...(!hasEstimatedCompletionField
      ? [ESTIMATED_COMPLETION_FIELD_NAME]
      : []),
  ];
  const hasMore = currentPage < lastPage;
  const assignedIssuesForChart = useMemo(
    () => allIssues.filter(issueIsAssignedToTarget),
    [allIssues],
  );
  const weekStarts = useMemo(
    () => getAvailableWeekStarts(assignedIssuesForChart, currentWeekStart),
    [assignedIssuesForChart, currentWeekStart],
  );
  const selectedChartWeek = weekStarts.includes(selectedWeekStart)
    ? selectedWeekStart
    : currentWeekStart;
  const weeklyTaskCounts = useMemo(
    () =>
      selectedChartWeek
        ? buildWeeklyTaskCounts(assignedIssuesForChart, selectedChartWeek)
        : [],
    [assignedIssuesForChart, selectedChartWeek],
  );
  const weeklyChartGeometry = useMemo(
    () => getWeeklyChartGeometry(weeklyTaskCounts),
    [weeklyTaskCounts],
  );

  useEffect(() => {
    const dialog = taskDialogRef.current;
    if (!dialog) return;
    if (expandedIssue && !dialog.open) {
      dialog.showModal();
    } else if (!expandedIssue && dialog.open) {
      dialog.close();
    }
  }, [expandedIssue]);

  function toggleSort(column: TaskSortColumn) {
    setSortConfig((current) => {
      if (current?.column !== column) {
        return { column, direction: "asc" };
      }
      if (current.direction === "asc") {
        return { column, direction: "desc" };
      }
      return null;
    });
    setPage(1);
  }

  function sortableHeader(column: TaskSortColumn, label: string) {
    const active = sortConfig?.column === column;
    const nextAction =
      active && sortConfig.direction === "desc"
        ? "clear sorting"
        : active
          ? "descending"
          : "ascending";
    return (
      <th
        aria-sort={
          active
            ? sortConfig?.direction === "asc"
              ? "ascending"
              : "descending"
            : "none"
        }
        key={column}
      >
        <button
          className={`sort-header ${active ? "active" : ""}`}
          type="button"
          aria-label={`Sort by ${label} ${nextAction}`}
          onClick={() => toggleSort(column)}
        >
          {label}
          <span aria-hidden="true">
            {active ? (sortConfig?.direction === "asc" ? "↑" : "↓") : "↕"}
          </span>
        </button>
      </th>
    );
  }

  const loadStatusOptions = useCallback(() => {
    if (statusOptions) return Promise.resolve(statusOptions);
    if (statusRequest.current) return statusRequest.current;

    setStatusOptionsLoading(true);
    setStatusOptionsError("");
    const request = (async () => {
      try {
        const response = await fetch("/api/issue-statuses", {
          cache: "no-store",
        });
        const payload: unknown = await response.json();

        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : "Redmine statuses could not be loaded.";
          throw new Error(message);
        }
        if (!isRedmineIssueStatusesResponse(payload)) {
          throw new Error("Redmine returned an invalid status response.");
        }

        setStatusOptions(payload.statuses);
        return payload.statuses;
      } catch (caught) {
        const message =
          caught instanceof Error
            ? caught.message
            : "Redmine statuses could not be loaded.";
        setStatusOptionsError(message);
        throw new Error(message);
      } finally {
        setStatusOptionsLoading(false);
      }
    })();

    const trackedRequest = request.finally(() => {
      if (statusRequest.current === trackedRequest) {
        statusRequest.current = null;
      }
    });
    statusRequest.current = trackedRequest;
    return trackedRequest;
  }, [statusOptions]);

  async function loadIssueDetails(
    issue: RedmineIssue,
    request: IssueDetailsRequest,
  ) {
    try {
      const response = await fetch(`/api/issues/${issue.id}`, {
        cache: "no-store",
        signal: request.controller.signal,
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          isRecord(payload) && typeof payload.error === "string"
            ? payload.error
            : "Redmine issue details could not be loaded.";
        throw new Error(message);
      }
      if (!isRecord(payload) || !isRedmineIssue(payload.issue)) {
        throw new Error("Redmine returned invalid issue details.");
      }
      if (issueDetailsRequest.current !== request) return;

      const currentIssue =
        allIssuesRef.current.find(({ id }) => id === issue.id) ?? issue;
      const enrichedIssue: RedmineIssue = {
        ...currentIssue,
        custom_fields: payload.issue.custom_fields,
      };
      const nextIssues = mergeIssues(allIssuesRef.current, [enrichedIssue]);
      allIssuesRef.current = nextIssues;
      setAllIssues(nextIssues);

      if (snapshotBuilding.current) {
        const buildingIssues = mergeIssues(
          Array.from(snapshotBuilding.current.values()),
          [enrichedIssue],
        );
        snapshotBuilding.current.clear();
        for (const buildingIssue of buildingIssues) {
          snapshotBuilding.current.set(buildingIssue.id, buildingIssue);
        }
      }

      const updatedIssue =
        nextIssues.find(({ id }) => id === issue.id) ?? enrichedIssue;
      setSupportPoints(
        getIssueCustomFieldValue(updatedIssue, SUPPORT_POINTS_FIELD_NAME),
      );
      setEstimatedCompletionTime(
        getIssueCustomFieldValue(
          updatedIssue,
          ESTIMATED_COMPLETION_FIELD_NAME,
        ),
      );
    } catch (caught) {
      if (
        request.controller.signal.aborted ||
        issueDetailsRequest.current !== request
      ) {
        return;
      }
      setIssueDetailsError(
        caught instanceof Error
          ? caught.message
          : "Redmine issue details could not be loaded.",
      );
    } finally {
      if (issueDetailsRequest.current === request) {
        issueDetailsRequest.current = null;
        setIssueDetailsLoading(false);
      }
    }
  }

  function closeIssueDetails() {
    if (issueDetailsRequest.current) {
      issueDetailsRequest.current.controller.abort();
      issueDetailsRequest.current = null;
    }
    setIssueDetailsLoading(false);
    setIssueDetailsError("");
    setExpandedIssueId(null);
    if (taskDialogRef.current?.open) {
      taskDialogRef.current.close();
    }
    if (detailTriggerRef.current?.isConnected) {
      detailTriggerRef.current.focus();
    }
  }

  async function toggleIssueDetails(
    issue: RedmineIssue,
    trigger: HTMLButtonElement,
  ) {
    if (expandedIssueId === issue.id) {
      closeIssueDetails();
      return;
    }

    issueDetailsRequest.current?.controller.abort();
    detailTriggerRef.current = trigger;
    const request: IssueDetailsRequest = {
      issueId: issue.id,
      controller: new AbortController(),
    };
    issueDetailsRequest.current = request;
    setExpandedIssueId(issue.id);
    setSelectedStatusId(issue.status.id);
    setIssueDetailsLoading(true);
    setIssueDetailsError("");
    setNote("");
    setSupportPoints(getIssueCustomFieldValue(issue, SUPPORT_POINTS_FIELD_NAME));
    setEstimatedCompletionTime(
      getIssueCustomFieldValue(issue, ESTIMATED_COMPLETION_FIELD_NAME),
    );
    setSaveError("");
    setSaveMessage("");
    void loadIssueDetails(issue, request);
    try {
      await loadStatusOptions();
    } catch {
      return;
    }
  }

  async function saveIssue(issue: RedmineIssue) {
    if (selectedStatusId === null) {
      setSaveError("Choose a status before saving.");
      return;
    }

    const selectedStatus = getStatusOptionsForIssue(
      issue,
      statusOptions ?? [],
    ).find((status) => status.id === selectedStatusId);
    if (!selectedStatus) {
      setSaveError("Choose a status available for this task.");
      return;
    }

    const supportPointsChanged =
      supportPoints !==
      getIssueCustomFieldValue(issue, SUPPORT_POINTS_FIELD_NAME);
    const estimatedCompletionTimeChanged =
      estimatedCompletionTime !==
      getIssueCustomFieldValue(issue, ESTIMATED_COMPLETION_FIELD_NAME);
    if (
      supportPointsChanged &&
      !hasIssueCustomField(issue, SUPPORT_POINTS_FIELD_NAME)
    ) {
      setSaveError(
        `Redmine did not return the "${SUPPORT_POINTS_FIELD_NAME}" field for this task.`,
      );
      return;
    }
    if (
      supportPointsChanged &&
      supportPoints !== "" &&
      !/^\d+(?:\.\d+)?$/.test(supportPoints)
    ) {
      setSaveError("Poin Support must be a non-negative number using a dot for decimals.");
      return;
    }
    if (
      estimatedCompletionTimeChanged &&
      !hasIssueCustomField(issue, ESTIMATED_COMPLETION_FIELD_NAME)
    ) {
      setSaveError(
        `Redmine did not return the "${ESTIMATED_COMPLETION_FIELD_NAME}" field for this task.`,
      );
      return;
    }
    if (
      estimatedCompletionTimeChanged &&
      estimatedCompletionTime !== "" &&
      !ESTIMATED_COMPLETION_OPTIONS.some(
        (option) => option === estimatedCompletionTime,
      )
    ) {
      setSaveError("Choose a valid estimated completion time.");
      return;
    }

    const customFieldChanges = new Map<string, string>();
    if (supportPointsChanged) {
      customFieldChanges.set(
        normalizeCustomFieldName(SUPPORT_POINTS_FIELD_NAME),
        supportPoints,
      );
    }
    if (estimatedCompletionTimeChanged) {
      customFieldChanges.set(
        normalizeCustomFieldName(ESTIMATED_COMPLETION_FIELD_NAME),
        estimatedCompletionTime,
      );
    }

    setSavingIssueId(issue.id);
    setSaveError("");
    setSaveMessage("");

    try {
      const response = await fetch(`/api/issues/${issue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statusId: selectedStatusId,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(supportPointsChanged ? { supportPoints } : {}),
          ...(estimatedCompletionTimeChanged
            ? { estimatedCompletionTime }
            : {}),
        }),
      });
      const payload: unknown = await response.json();

      if (!response.ok) {
        const message =
          isRecord(payload) && typeof payload.error === "string"
            ? payload.error
            : "The task update could not be saved to Redmine.";
        throw new Error(message);
      }

      const updatedIssue: RedmineIssue = {
        ...issue,
        status: { id: selectedStatus.id, name: selectedStatus.name },
        ...(customFieldChanges.size > 0
          ? {
              custom_fields: issue.custom_fields?.map((field) => {
                const nextValue = customFieldChanges.get(
                  normalizeCustomFieldName(field.name),
                );
                return nextValue === undefined
                  ? field
                  : { ...field, value: nextValue };
              }),
            }
          : {}),
        updated_on: new Date().toISOString(),
      };
      const nextIssues = mergeIssues(allIssuesRef.current, [updatedIssue]);
      allIssuesRef.current = nextIssues;
      if (snapshotBuilding.current) {
        const buildingIssues = mergeIssues(
          Array.from(snapshotBuilding.current.values()),
          [updatedIssue],
        );
        snapshotBuilding.current.clear();
        for (const buildingIssue of buildingIssues) {
          snapshotBuilding.current.set(buildingIssue.id, buildingIssue);
        }
      }
      setAllIssues(nextIssues);
      if (snapshotCompleteRef.current) {
        setIssueCounts(
          getIssueBucketCounts(nextIssues, statusOptionsRef.current ?? []),
        );
        const summary = buildDailySummary(
          nextIssues,
          statusOptionsRef.current ?? [],
        );
        setDailySummary(summary);
        setSummaryError(
          summary ? "" : "Redmine did not return a Closed issue status.",
        );
      }
      setLastUpdated(updatedIssue.updated_on);
      setNote("");
      setSaveMessage(
        customFieldChanges.size > 0
          ? "The task status and detail fields were updated in Redmine."
          : note.trim()
            ? "The status and public note were sent to Redmine."
            : "The status was updated in Redmine.",
      );
      closeIssueDetails();
    } catch (caught) {
      setSaveError(
        caught instanceof Error
          ? caught.message
          : "The task update could not be saved to Redmine.",
      );
    } finally {
      setSavingIssueId(null);
    }
  }

  async function requestNotificationPermission() {
    if (!("Notification" in window)) {
      setNotificationPermission("unsupported");
      notificationPermissionRef.current = "unsupported";
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      notificationPermissionRef.current = permission;
      setNotificationPermissionError("");
    } catch {
      setNotificationPermissionError(
        "The browser could not request notification permission. Check this site's browser settings.",
      );
    }
  }

  return (
    <main className="app-shell">
      <section className="main-panel" id="tickets">
        <div className="content">
          {/* <div className="welcome-row">
            <button
              className="button button-secondary refresh-button"
              type="button"
              onClick={() => void fetchSnapshot(true)}
              disabled={refreshing || loading}
            >
              <span className={refreshing ? "spin" : ""}>
                <Icon name="refresh" size={16} />
              </span>
              Refresh all tasks
            </button>
          </div> */}

          <div className="stats-grid">
            <article className="stat-card">
              <div className="stat-top">
                <span className="stat-label">Tasks created today</span>
                <span className="stat-icon violet">
                  <Icon name="inbox" size={17} />
                </span>
              </div>
              <div className="stat-value">
                {dailySummary?.tasksCreatedToday ?? "—"}
              </div>
              <div className="stat-foot">
                <span className="stat-dot violet-dot" /> Assigned to you ·
                Jakarta time
              </div>
            </article>
            <article className="stat-card">
              <div className="stat-top">
                <span className="stat-label">Open tasks created today</span>
                <span className="stat-icon blue">
                  <Icon name="clock" size={17} />
                </span>
              </div>
              <div className="stat-value">{dailySummary?.openTasks ?? "—"}</div>
              <div className="stat-foot">
                <span className="stat-dot blue-dot" /> Across all statuses
              </div>
            </article>
            <article className="stat-card">
              <div className="stat-top">
                <span className="stat-label">High priority created today</span>
                <span className="stat-icon orange">
                  <Icon name="alert" size={17} />
                </span>
              </div>
              <div className="stat-value">
                {dailySummary?.highPriorityTasks ?? "—"}
              </div>
              <div className="stat-foot">
                <span className="stat-dot orange-dot" /> Across all statuses
              </div>
            </article>
            <article className="stat-card">
              <div className="stat-top">
                <span className="stat-label">Closed tasks created today</span>
                <span className="stat-icon green">
                  <Icon name="check" size={17} />
                </span>
              </div>
              <div className="stat-value">
                {dailySummary?.closedTasks ?? "—"}
              </div>
              <div className="stat-foot">
                <span className="stat-dot green-dot" /> Currently in Closed
                status
              </div>
            </article>
          </div>

          <section className="ticket-section" aria-labelledby="ticket-heading">
            <div className="section-heading">
              <div>
                <div className="heading-line">
                  <h2 id="ticket-heading">My tasks</h2>
                  <span className="heading-count">
                    {redmineBaseUrl ? searchedIssues.length : "—"}
                  </span>
                </div>
                <p>Tasks assigned to you or listing you as Follow Up By.</p>
              </div>
              <div className="section-heading-tools">
                {notificationPermissionChecked &&
                  notificationPermission === "default" && (
                    <button
                      className="button notification-cta"
                      type="button"
                      onClick={() => void requestNotificationPermission()}
                    >
                      <Icon name="bell" size={16} />
                      Enable desktop notifications
                    </button>
                  )}
                {notificationPermission === "granted" && (
                  <span className="notification-status">
                    <Icon name="bell" size={15} />
                    Desktop notifications enabled
                  </span>
                )}
                <div className="task-search">
                  <Icon name="search" size={16} />
                  <input
                    type="text"
                    role="searchbox"
                    aria-label="Search tasks in the current tab"
                    placeholder="Search tasks..."
                    value={taskSearch}
                    onChange={(event) => {
                      setTaskSearch(event.target.value);
                      setPage(1);
                    }}
                  />
                  {taskSearch && (
                    <button
                      className="task-search-clear"
                      type="button"
                      aria-label="Clear task search"
                      onClick={() => {
                        setTaskSearch("");
                        setPage(1);
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {summaryError && (
              <div className="notice warning-notice" role="status">
                {summaryError}
              </div>
            )}
            {loading && issues.length > 0 && (
              <div className="notice info-notice" role="status">
                Showing tasks as they arrive. Tab counts will be complete when
                the full snapshot finishes loading.
              </div>
            )}
            {notificationPermission === "denied" && (
              <div className="notice warning-notice">
                Notifications are blocked in this browser. Change this
                site&apos;s permissions in your browser settings to enable them.
              </div>
            )}
            {notificationPermission === "unsupported" && (
              <div className="notice warning-notice">
                This browser does not support desktop notifications.
              </div>
            )}
            {notificationPermission === "default" &&
              notificationPermissionChecked && (
                <div className="notice info-notice">
                  Click “Enable desktop notifications” and allow notifications
                  in your browser to receive task alerts while this dashboard is
                  open in another tab.
                </div>
              )}
            {notificationPermissionError && (
              <div className="notice warning-notice" role="alert">
                {notificationPermissionError}
              </div>
            )}
            {notificationPermission === "granted" && (
              <div className="notice info-notice">
                Notifications are enabled for new tasks, Ready to test, and
                Deploy status changes. Keep this dashboard open; background
                browser tabs may check less frequently.
              </div>
            )}
            {error && (
              <div className="notice error-notice" role="alert">
                <Icon name="alert" size={17} />
                <span>
                  {error}
                  {issues.length > 0 && lastUpdated
                    ? ` Showing the last successfully loaded data from ${relativeTime(lastUpdated)}.`
                    : ""}
                </span>
              </div>
            )}
            {liveError && (
              <div className="notice warning-notice" role="status">
                {liveError}
              </div>
            )}

            <div className="table-toolbar">
              <div
                className="filter-tabs"
                role="tablist"
                aria-label="Task tabs"
              >
                {(
                  [
                    ["new-task", "New task"],
                    ["ready-to-test", "Ready to test"],
                    ["deploy", "Deploy"],
                    ["not-completed", "Not Completed"],
                    ["completed", "Completed"],
                    ["all", "All"],
                  ] as const satisfies readonly [RedmineIssueBucket, string][]
                ).map(([value, label]) => (
                  <button
                    className={`filter-tab ${bucket === value ? "active" : ""}`}
                    key={value}
                    onClick={() => {
                      setBucket(value);
                      setPage(1);
                      setError("");
                    }}
                    role="tab"
                    aria-selected={bucket === value}
                    type="button"
                  >
                    {label}{" "}
                    <span className="filter-tab-count">
                      ({issueCounts?.[value] ?? "—"})
                    </span>
                  </button>
                ))}
              </div>
              <div className="updated-label">
                <span
                  className={`live-dot ${
                    loading || refreshing
                      ? "loading"
                      : (error && !redmineBaseUrl) ||
                          liveConnection === "reconnecting"
                        ? "error"
                        : ""
                  }`}
                />
                {loading
                  ? "Loading all task data..."
                  : refreshing
                    ? "Refreshing all task data..."
                    : liveConnection === "connected"
                      ? `Live updates · Checked ${lastSuccessfulCheck ? relativeTime(lastSuccessfulCheck) : "just now"}${lastUpdated ? ` · Task updated ${relativeTime(lastUpdated)}` : ""}`
                      : liveConnection === "reconnecting"
                        ? `Retrying live updates${lastSuccessfulCheck ? ` · Last successful check ${relativeTime(lastSuccessfulCheck)}` : ""}`
                        : error
                          ? "Not connected"
                          : "Waiting for live updates"}
              </div>
            </div>

            <div className="mobile-table-hint" aria-hidden="true">
              Swipe horizontally to see all columns <span>→</span>
            </div>
            <div
              className="ticket-table-wrap"
              role="region"
              aria-label="Task table. Scroll horizontally to view all columns."
              tabIndex={0}
            >
              <table className="ticket-table">
                <thead>
                  <tr>
                    <th>TASK</th>
                    {sortableHeader("status", "STATUS")}
                    {sortableHeader("priority", "PRIORITY")}
                    {sortableHeader("start-date", "START DATE")}
                    {sortableHeader("due-date", "DUE DATE")}
                    {sortableHeader("updated", "UPDATED")}
                    <th>
                      <span className="sr-only">Open task</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading && issues.length === 0 ? (
                    <tr>
                      <td className="empty-cell loading-cell" colSpan={7}>
                        <span className="table-loader" role="status">
                          <span className="table-spinner" />
                          <span>Loading all task data...</span>
                        </span>
                      </td>
                    </tr>
                  ) : issues.length === 0 ? (
                    <tr>
                      <td className="empty-cell" colSpan={7}>
                        {error
                          ? "Tasks could not be loaded. Check the Redmine connection and try again."
                          : normalizedTaskSearch
                            ? loading
                              ? "No matching tasks have loaded yet. Results may appear as the snapshot continues loading."
                              : `No tasks match “${taskSearch.trim()}” in this tab.`
                            : "No tasks found in this tab."}
                      </td>
                    </tr>
                  ) : (
                    issues.map((issue) => (
                          <tr key={issue.id}>
                            <td>
                              <div className="ticket-cell">
                                <a
                                  className="ticket-title-link"
                                  href={issueUrl(redmineBaseUrl, issue.id)}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <span className="ticket-id">#{issue.id}</span>
                                  <span className="ticket-main">
                                    <strong>{issue.subject}</strong>
                                    <span>
                                      {issue.project.name}
                                      <i />
                                      {issue.tracker.name}
                                    </span>
                                  </span>
                                </a>
                                <button
                                  className={`detail-toggle ${expandedIssueId === issue.id ? "expanded" : ""}`}
                                  type="button"
                                  aria-label={
                                    expandedIssueId === issue.id
                                      ? `Close details for task ${issue.id}`
                                      : `Open details for task ${issue.id}`
                                  }
                                  aria-expanded={expandedIssueId === issue.id}
                                  aria-haspopup="dialog"
                                  onClick={(event) =>
                                    void toggleIssueDetails(
                                      issue,
                                      event.currentTarget,
                                    )
                                  }
                                >
                                  <span>
                                    {expandedIssueId === issue.id
                                      ? "Close"
                                      : "Details"}
                                  </span>
                                  <Icon name="chevron" size={15} />
                                </button>
                              </div>
                            </td>
                            <td>
                              <span
                                className={`status-pill ${statusTone(issue.status.name)}`}
                              >
                                <span className="status-dot" />
                                {issue.status.name}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`priority-label ${priorityTone(issue.priority.name)}`}
                              >
                                <span className="priority-mark">↑</span>
                                {issue.priority.name}
                              </span>
                            </td>
                            <td className="start-date">
                              {formatDate(issue.created_on)}
                            </td>
                            <td className="due-date">
                              {issue.due_date
                                ? formatDate(issue.due_date)
                                : "—"}
                            </td>
                            <td className="updated-cell">
                              {relativeTime(issue.updated_on)}
                            </td>
                            <td>
                              <a
                                className="row-link"
                                href={issueUrl(redmineBaseUrl, issue.id)}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open task ${issue.id} in Redmine`}
                              >
                                <Icon name="arrow" size={16} />
                              </a>
                            </td>
                          </tr>
                    ))
                  )}
                </tbody>
              </table>
              {(loading || refreshing) && issues.length > 0 && (
                <div className="table-loading-overlay" role="status">
                  <span className="table-spinner" />
                  <span>
                    {refreshing
                      ? "Refreshing all task data..."
                      : "Loading all task data..."}
                  </span>
                </div>
              )}
            </div>

            <div className="table-footer">
              <div className="pagination-controls">
                <label className="page-size-control">
                  Rows per page
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setPage(1);
                      setError("");
                    }}
                  >
                    {[5, 10, 25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="pagination-button"
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Previous
                </button>
                <span className="page-number">Page {currentPage}</span>
                <button
                  className="pagination-button"
                  type="button"
                  disabled={!hasMore}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </button>
              </div>
              <span className="redmine-source">
                <span
                  className={`source-dot ${redmineBaseUrl ? "connected" : "pending"}`}
                />
                {redmineBaseUrl
                  ? normalizedTaskSearch
                    ? `Showing ${issues.length} of ${searchedIssues.length} matching tasks`
                    : `Showing ${issues.length} tasks`
                  : "Waiting for Redmine"}
              </span>
            </div>
            <dialog
              className="task-dialog"
              ref={taskDialogRef}
              aria-labelledby="task-dialog-title"
              aria-modal="true"
              onCancel={(event) => {
                event.preventDefault();
                closeIssueDetails();
              }}
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  closeIssueDetails();
                }
              }}
            >
              {expandedIssue && (
                <>
                  <header className="task-dialog-header">
                    <div className="task-dialog-heading">
                      <div className="detail-eyebrow">
                        TASK #{expandedIssue.id}
                      </div>
                      <h2 id="task-dialog-title">{expandedIssue.subject}</h2>
                      <p>
                        {expandedIssue.project.name}
                        <span aria-hidden="true"> · </span>
                        {expandedIssue.tracker.name}
                      </p>
                    </div>
                    <button
                      className="task-dialog-close"
                      type="button"
                      aria-label={`Close details for task ${expandedIssue.id}`}
                      onClick={closeIssueDetails}
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </header>
                  <div className="ticket-details task-dialog-body">
                    <section className="description-section">
                      <div className="detail-eyebrow">DESCRIPTION</div>
                      <div className="description-content">
                        {expandedIssue.description?.trim() ||
                          "This task has no description."}
                      </div>
                    </section>
                    <form
                      className="issue-editor"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveIssue(expandedIssue);
                      }}
                    >
                      <div className="editor-title">Update task</div>
                      {issueDetailsError && (
                        <div
                          className="editor-feedback error"
                          role="alert"
                        >
                          {issueDetailsError}
                        </div>
                      )}
                      {!issueDetailsLoading &&
                        !issueDetailsError &&
                        missingCustomFieldNames.length > 0 && (
                          <div
                            className="editor-feedback error"
                            role="status"
                          >
                            Redmine did not return{" "}
                            {missingCustomFieldNames.join(" and ")} for this
                            task. Make the custom field available to this
                            task&apos;s tracker or project in Redmine.
                          </div>
                        )}
                      <label className="editor-field">
                        <span>Status</span>
                        <select
                          value={
                            selectedStatusId ?? expandedIssue.status.id
                          }
                          onChange={(event) =>
                            setSelectedStatusId(Number(event.target.value))
                          }
                          disabled={
                            statusOptionsLoading ||
                            !expandedIssueStatusOptions.length
                          }
                        >
                          {expandedIssueStatusOptions.map((status) => (
                            <option key={status.id} value={status.id}>
                              {status.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="editor-field">
                        <span>
                          {SUPPORT_POINTS_FIELD_NAME}
                          {issueDetailsLoading ? (
                            <b>Loading...</b>
                          ) : issueDetailsError ? (
                            <b>Could not load</b>
                          ) : !hasSupportPointsField ? (
                            <b>Unavailable in Redmine</b>
                          ) : null}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={supportPoints}
                          onChange={(event) =>
                            setSupportPoints(event.target.value)
                          }
                          disabled={
                            issueDetailsLoading ||
                            Boolean(issueDetailsError) ||
                            !hasSupportPointsField
                          }
                          placeholder="Enter support points"
                        />
                      </label>
                      <label className="editor-field">
                        <span>
                          {ESTIMATED_COMPLETION_LABEL}
                          {issueDetailsLoading ? (
                            <b>Loading...</b>
                          ) : issueDetailsError ? (
                            <b>Could not load</b>
                          ) : !hasEstimatedCompletionField ? (
                            <b>Unavailable in Redmine</b>
                          ) : null}
                        </span>
                        <select
                          value={estimatedCompletionTime}
                          onChange={(event) =>
                            setEstimatedCompletionTime(event.target.value)
                          }
                          disabled={
                            issueDetailsLoading ||
                            Boolean(issueDetailsError) ||
                            !hasEstimatedCompletionField
                          }
                        >
                          <option value="">Not set</option>
                          {estimatedCompletionTime &&
                            !hasCurrentEstimatedCompletionOption && (
                              <option
                                value={estimatedCompletionTime}
                                disabled
                              >
                                {estimatedCompletionTime} (current value)
                              </option>
                            )}
                          {ESTIMATED_COMPLETION_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </label>
                      {missingDeployedStatusNames.length > 0 && (
                        <div
                          className="editor-feedback error"
                          role="alert"
                        >
                          Redmine is missing these expected statuses:{" "}
                          {missingDeployedStatusNames.join(", ")}.
                        </div>
                      )}
                      <label className="editor-field">
                        <span>
                          Public note <b>Optional</b>
                        </span>
                        <textarea
                          value={note}
                          onChange={(event) => setNote(event.target.value)}
                          placeholder="Optional public note..."
                          rows={4}
                        />
                      </label>
                      <p className="workflow-hint">
                        Redmine will check whether the status transition is
                        allowed by the task workflow.
                      </p>
                      {statusOptionsLoading && (
                        <div className="editor-feedback">
                          Loading statuses...
                        </div>
                      )}
                      {statusOptionsError && (
                        <div className="editor-feedback error" role="alert">
                          {statusOptionsError}
                        </div>
                      )}
                      {saveError && (
                        <div className="editor-feedback error" role="alert">
                          {saveError}
                        </div>
                      )}
                      {saveMessage && (
                        <div className="editor-feedback success">
                          {saveMessage}
                        </div>
                      )}
                      <button
                        className="button save-ticket-button"
                        type="submit"
                        disabled={
                          savingIssueId === expandedIssue.id ||
                          !expandedIssueStatusOptions.length ||
                          !selectedStatusIsAvailable
                        }
                      >
                        {savingIssueId === expandedIssue.id
                          ? "Saving..."
                          : "Save to Redmine"}
                      </button>
                    </form>
                  </div>
                </>
              )}
            </dialog>
          </section>

          <section
            className="weekly-chart-card"
            aria-labelledby="weekly-chart-heading"
          >
            <div className="weekly-chart-header">
              <div>
                <h2 id="weekly-chart-heading">Tasks created per day</h2>
                <p>Currently assigned to you · Monday–Friday · Jakarta time</p>
              </div>
              <label className="weekly-chart-filter">
                <span>Week</span>
                <select
                  aria-label="Select chart week"
                  value={weekStarts.length > 0 ? selectedChartWeek : ""}
                  onChange={(event) => setSelectedWeekStart(event.target.value)}
                  disabled={!snapshotComplete || weekStarts.length === 0}
                >
                  {weekStarts.length === 0 ? (
                    <option value="">Loading weeks...</option>
                  ) : (
                    weekStarts.map((weekStart) => (
                      <option key={weekStart} value={weekStart}>
                        {weekStart === currentWeekStart ? "This week · " : ""}
                        {formatWeekRange(weekStart)}
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>
            {!snapshotComplete || !selectedChartWeek ? (
              <div className="weekly-chart-empty" role="status">
                {error
                  ? "The chart will be available when task data has loaded."
                  : "Loading task history for the chart..."}
              </div>
            ) : (
              <figure className="weekly-chart-figure">
                <svg
                  className="weekly-chart-svg"
                  viewBox="0 0 720 255"
                  role="img"
                  aria-labelledby="weekly-chart-svg-title weekly-chart-svg-description"
                >
                  <title id="weekly-chart-svg-title">
                    Tasks created each weekday
                  </title>
                  <desc id="weekly-chart-svg-description">
                    {weeklyTaskCounts
                      .map(
                        ({ weekday, count }) =>
                          `${weekday}: ${count} ${count === 1 ? "task" : "tasks"}`,
                      )
                      .join(". ")}
                  </desc>
                  {weeklyChartGeometry.tickValues.map(({ value, y }) => (
                    <g key={value}>
                      <line
                        className="weekly-chart-gridline"
                        x1="52"
                        x2="692"
                        y1={y}
                        y2={y}
                      />
                      <text
                        className="weekly-chart-axis-label"
                        x="40"
                        y={y + 4}
                        textAnchor="end"
                      >
                        {value}
                      </text>
                    </g>
                  ))}
                  <polyline
                    className="weekly-chart-line"
                    points={weeklyChartGeometry.polyline}
                  />
                  {weeklyChartGeometry.points.map((point) => (
                    <g key={point.date}>
                      <circle
                        className="weekly-chart-point"
                        cx={point.x}
                        cy={point.y}
                        r="5"
                      >
                        <title>
                          {`${point.weekday}, ${formatWeekdayDate(point.date)}: ${point.count} ${point.count === 1 ? "task" : "tasks"}`}
                        </title>
                      </circle>
                      <text
                        className="weekly-chart-value"
                        x={point.x}
                        y={Math.max(point.y - 12, 12)}
                        textAnchor="middle"
                      >
                        {point.count}
                      </text>
                      <text
                        className="weekly-chart-day"
                        x={point.x}
                        y="220"
                        textAnchor="middle"
                      >
                        {point.weekday.slice(0, 3)}
                      </text>
                      <text
                        className="weekly-chart-date"
                        x={point.x}
                        y="240"
                        textAnchor="middle"
                      >
                        {formatWeekdayDate(point.date)}
                      </text>
                    </g>
                  ))}
                </svg>
                <figcaption className="weekly-chart-caption">
                  {formatWeekRange(selectedChartWeek)} ·{" "}
                  {weeklyTaskCounts.reduce(
                    (total, item) => total + item.count,
                    0,
                  )}{" "}
                  tasks created
                </figcaption>
              </figure>
            )}
          </section>

          <footer className="page-footer">
            {/* <span>
              Mutiara Desk <span className="footer-separator">/</span> Personal
              workspace
            </span> */}
            <span>
              {redmineBaseUrl
                ? error
                  ? "Redmine connection interrupted; showing the last loaded data"
                  : "Connected to Redmine"
                : "Waiting for Redmine configuration"}
            </span>
          </footer>
        </div>
      </section>
    </main>
  );
}
