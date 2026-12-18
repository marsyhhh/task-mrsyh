"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  isRecord,
  isRedmineIssue,
  isRedmineIssueStatusesResponse,
  isRedmineStatusClosed,
  issueUrl,
  REDMINE_TEAM_GROUP_ID,
  REDMINE_TEAM_GROUP_NAME,
  type RedmineIssue,
  type RedmineIssueJournal,
  type RedmineJournalDetail,
  type RedmineIssueStatus,
} from "@/lib/redmine";

const REDMINE_TARGET_USER_NAME = "Marsyah Fajar Muharam";
const REDMINE_FOLLOW_UP_FIELD_ID = 11;
const SUMMARY_TIME_ZONE = "Asia/Jakarta";
const STATUS_TRANSITIONS: Record<string, string[]> = {
  new: ["In Progress"],
  "in progress": ["Closed"],
  "ready to test": ["Testing"],
  testing: ["Test-Passed", "Test-Failed"],
  deployed: ["Closed"],
};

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
type DashboardTaskTab =
  | "support"
  | "enhancement"
  | "bug-fix"
  | "team"
  | "all";
type DashboardCategoryTab = Exclude<DashboardTaskTab, "all" | "team">;

interface DashboardTaskSection {
  id: string;
  label: string;
  issues: RedmineIssue[];
}

const DASHBOARD_TABS = [
  { value: "support", label: "Support" },
  { value: "enhancement", label: "Enhancement" },
  { value: "bug-fix", label: "Bug Fix" },
  { value: "team", label: "Team" },
  { value: "all", label: "All" },
] as const satisfies readonly {
  value: DashboardTaskTab;
  label: string;
}[];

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

interface DailyTaskCount {
  date: string;
  assigneeCount: number;
  followUpByCount: number;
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
      (value.filterIndex === 0 ||
        value.filterIndex === 1 ||
        value.filterIndex === 2) &&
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

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    isRecord(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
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

function issueIsFollowUpByTarget(issue: RedmineIssue) {
  return (
    issue.custom_fields?.some(
      (field) =>
        field.id === REDMINE_FOLLOW_UP_FIELD_ID &&
        typeof field.value === "string" &&
        field.value.trim().toLocaleLowerCase("en") ===
          REDMINE_TARGET_USER_NAME.toLocaleLowerCase("en"),
    ) === true
  );
}

function issueIsAssignedToTeam(issue: RedmineIssue) {
  return issue.assigned_to?.id === REDMINE_TEAM_GROUP_ID;
}

function issueIsOwnedByTarget(issue: RedmineIssue) {
  return issueIsAssignedToTarget(issue) || issueIsFollowUpByTarget(issue);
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

function getStatusTransitions(
  issue: RedmineIssue,
  statuses: RedmineIssueStatus[],
) {
  const sourceStatusName = normalizedStatusName(issue.status.name);
  if (
    !Object.prototype.hasOwnProperty.call(
      STATUS_TRANSITIONS,
      sourceStatusName,
    )
  ) {
    return { statuses: [], missing: [] };
  }
  const targetNames = STATUS_TRANSITIONS[sourceStatusName];

  const statusesByName = new Map(
    statuses.map((status) => [normalizedStatusName(status.name), status]),
  );
  const availableStatuses = targetNames.flatMap((name) => {
    const status = statusesByName.get(normalizedStatusName(name));
    return status ? [status] : [];
  });
  const availableNames = new Set(
    availableStatuses.map((status) => normalizedStatusName(status.name)),
  );

  return {
    statuses: availableStatuses,
    missing: targetNames.filter(
      (name) => !availableNames.has(normalizedStatusName(name)),
    ),
  };
}

function issueIsNewTask(issue: RedmineIssue) {
  return (
    issueIsAssignedToTarget(issue) &&
    ["new", "in progress", "pending"].includes(
      normalizedStatusName(issue.status.name),
    )
  );
}

function getDashboardTabIssues(
  issues: RedmineIssue[],
  tab: DashboardTaskTab,
  statuses: RedmineIssueStatus[],
) {
  if (tab === "team") return issues.filter(issueIsAssignedToTeam);
  if (tab === "all") {
    return issues.filter(
      (issue) => issueIsOwnedByTarget(issue) || issueIsAssignedToTeam(issue),
    );
  }
  const ownedIssues = issues.filter(issueIsOwnedByTarget);

  const trackerIssues = ownedIssues.filter(
    (issue) => normalizedStatusName(issue.tracker.name) === tab.replace("-", " "),
  );
  if (tab !== "support") return trackerIssues;

  return trackerIssues.filter((issue) => {
    const status = normalizedStatusName(issue.status.name);
    return (
      ["new", "in progress", "pending"].includes(status) ||
      issueStatusIsClosed(issue, statuses)
    );
  });
}

function getDashboardStatusSections(
  tab: DashboardCategoryTab,
  issues: RedmineIssue[],
  statuses: RedmineIssueStatus[],
): DashboardTaskSection[] {
  const filterStatus = (statusName: string) =>
    issues.filter(
      (issue) => normalizedStatusName(issue.status.name) === statusName,
    );

  if (tab === "support") {
    return [
      { id: "support-new", label: "New", issues: filterStatus("new") },
      {
        id: "support-in-progress",
        label: "In Progress",
        issues: filterStatus("in progress"),
      },
      {
        id: "support-pending",
        label: "Pending",
        issues: filterStatus("pending"),
      },
      {
        id: "support-closed",
        label: "Closed",
        issues: issues.filter((issue) =>
          issueStatusIsClosed(issue, statuses),
        ),
      },
    ];
  }

  if (tab === "enhancement") {
    return [
      {
        id: "enhancement-ready-to-test",
        label: "Ready to test",
        issues: filterStatus("ready to test"),
      },
      {
        id: "enhancement-testing",
        label: "Testing",
        issues: filterStatus("testing"),
      },
      {
        id: "enhancement-deployed",
        label: "Deployed",
        issues: filterStatus("deployed"),
      },
      {
        id: "enhancement-all",
        label: "All",
        issues,
      },
    ];
  }

  return [
    {
      id: "bug-fix-ready-to-test",
      label: "Ready to test",
      issues: filterStatus("ready to test"),
    },
    {
      id: "bug-fix-testing",
      label: "Testing",
      issues: filterStatus("testing"),
    },
    {
      id: "bug-fix-deployed",
      label: "Deployed",
      issues: filterStatus("deployed"),
    },
    {
      id: "bug-fix-all",
      label: "All",
      issues,
    },
  ];
}

function getDashboardActiveTaskCount(
  tab: DashboardCategoryTab,
  issues: RedmineIssue[],
  statuses: RedmineIssueStatus[],
) {
  const excludedSectionId = tab === "support" ? "support-closed" : `${tab}-all`;
  return getDashboardStatusSections(tab, issues, statuses)
    .filter((section) => section.id !== excludedSectionId)
    .reduce((total, section) => total + section.issues.length, 0);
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
    issueIsNewTask(issue) &&
    (!previousIssue || !issueIsNewTask(previousIssue))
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

function addDaysToDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const MIN_CHART_RANGE_DAYS = 7;
const MAX_CHART_RANGE_DAYS = 31;

function getCurrentJakartaDateKey() {
  return dateInTimeZone(new Date().toISOString(), SUMMARY_TIME_ZONE);
}

function getMonthStartDateKey(dateKey: string) {
  return `${dateKey.slice(0, 7)}-01`;
}

function getMonthEndDateKey(dateKey: string) {
  const [year, month] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function getInclusiveDateCount(startDate: string, endDate: string) {
  if (!startDate || !endDate) return 0;
  const start = new Date(`${startDate}T00:00:00.000Z`).getTime();
  const end = new Date(`${endDate}T00:00:00.000Z`).getTime();
  return Math.floor((end - start) / 86_400_000) + 1;
}

function buildDailyTaskCounts(
  issues: RedmineIssue[],
  startDate: string,
  endDate: string,
): DailyTaskCount[] {
  const counts = new Map<
    string,
    { assigneeCount: number; followUpByCount: number }
  >();

  for (
    let date = startDate;
    date && date <= endDate;
    date = addDaysToDateKey(date, 1)
  ) {
    counts.set(date, { assigneeCount: 0, followUpByCount: 0 });
  }

  for (const issue of issues) {
    const createdDate = dateInTimeZone(issue.created_on, SUMMARY_TIME_ZONE);
    const dateCount = counts.get(createdDate);
    if (!dateCount) continue;

    if (issueIsAssignedToTarget(issue)) dateCount.assigneeCount += 1;
    if (issueIsFollowUpByTarget(issue)) dateCount.followUpByCount += 1;
  }

  return Array.from(counts, ([date, dateCount]) => ({ date, ...dateCount }));
}

function formatChartDate(dateKey: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${dateKey}T00:00:00.000Z`));
}

function getDailyChartGeometry(counts: DailyTaskCount[]) {
  const width = Math.max(720, 92 + Math.max(0, counts.length - 1) * 32);
  const left = 52;
  const right = 28;
  const top = 24;
  const bottom = 190;
  const dateStep =
    (width - left - right) / Math.max(1, counts.length - 1);
  const barWidth = Math.min(18, Math.max(10, dateStep * 0.28));
  const barGap = Math.min(4, dateStep * 0.08);
  const maximum = Math.max(
    1,
    ...counts.flatMap(({ assigneeCount, followUpByCount }) => [
      assigneeCount,
      followUpByCount,
    ]),
  );
  const tickValues = Array.from(
    new Set([0, Math.ceil(maximum / 2), maximum]),
  ).sort((leftValue, rightValue) => leftValue - rightValue);
  const getY = (value: number) =>
    top + ((maximum - value) / maximum) * (bottom - top);
  const getBars = (
    key: "assigneeCount" | "followUpByCount",
    series: "assignee" | "follow-up",
  ) =>
    counts.map((item, index) => {
      const centerX = left + index * dateStep;
      const height = (item[key] / maximum) * (bottom - top);
      return {
        ...item,
        count: item[key],
        x:
          series === "assignee"
            ? centerX - barGap / 2 - barWidth
            : centerX + barGap / 2,
        y: bottom - height,
        width: barWidth,
        height,
      };
    });
  const assigneeBars = getBars("assigneeCount", "assignee");
  const followUpByBars = getBars("followUpByCount", "follow-up");
  const datePoints = counts.map((item, index) => ({
    ...item,
    x: left + index * dateStep,
  }));

  return {
    width,
    datePoints,
    assigneeBars,
    followUpByBars,
    tickValues: tickValues.map((value) => ({ value, y: getY(value) })),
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

function formatIssueMetadataValue(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : null;
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const values = value.flatMap((item) => {
      if (typeof item === "string") return item.trim() ? [item.trim()] : [];
      if (typeof item === "number" && Number.isFinite(item)) {
        return [String(item)];
      }
      if (typeof item === "boolean") return [item ? "Yes" : "No"];
      return [];
    });
    return values.length > 0 ? values.join(", ") : null;
  }
  return null;
}

function formatIssueDetailDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function normalizeIssueMetadataLabel(label: string) {
  return label
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/:\s*$/, "")
    .toLocaleLowerCase("en");
}

function getIssueMetadata(issue: RedmineIssue) {
  const customFieldValue = (label: string) => {
    const field = issue.custom_fields?.find(
      ({ name }) =>
        normalizeIssueMetadataLabel(name) ===
        normalizeIssueMetadataLabel(label),
    );
    return formatIssueMetadataValue(field?.value) ?? "";
  };
  const estimatedHours =
    issue.estimated_hours === null || issue.estimated_hours === undefined
      ? ""
      : `${issue.estimated_hours} hours`;

  return {
    left: [
      { label: "Status", value: issue.status.name },
      { label: "Priority", value: issue.priority.name },
      { label: "Assignee", value: issue.assigned_to?.name ?? "" },
      { label: "Target version", value: issue.fixed_version?.name ?? "" },
      { label: "Tipe Task", value: customFieldValue("Tipe Task") },
      { label: "Requester", value: customFieldValue("Requester") },
      { label: "Request Date", value: customFieldValue("Request Date") },
      { label: "Request Via", value: customFieldValue("Request Via") },
      { label: "V-Tax Product", value: customFieldValue("V-Tax Product") },
      { label: "Poin", value: customFieldValue("Poin") },
      { label: "VToken", value: customFieldValue("VToken") },
    ],
    right: [
      {
        label: "Start date",
        value: formatIssueDetailDate(issue.start_date) ?? "",
      },
      { label: "Due date", value: formatIssueDetailDate(issue.due_date) ?? "" },
      { label: "% Done", value: `${issue.done_ratio}%` },
      { label: "Estimated time", value: estimatedHours },
      {
        label: "Test-Failed Cycle",
        value: customFieldValue("Test-Failed Cycle"),
      },
      { label: "Kategori Task", value: customFieldValue("Kategori Task") },
      {
        label: "Mitra Fee Based",
        value: customFieldValue("Mitra Fee Based"),
      },
      { label: "Poin Support", value: customFieldValue("Poin Support") },
      {
        label: "Estimasi Waktu Pengerjaan",
        value: customFieldValue("Estimasi Waktu Pengerjaan"),
      },
      { label: "Role", value: customFieldValue("Role") },
      { label: "Actual Time", value: customFieldValue("Actual Time") },
    ],
  };
}

function formatFileSize(size?: number) {
  if (size === undefined || !Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getTrustedRedmineUrl(value: string | undefined, baseUrl: string) {
  if (!value || !baseUrl) return null;
  try {
    const base = new URL(baseUrl);
    const url = new URL(value, base);
    return url.origin === base.origin &&
      url.pathname.startsWith(base.pathname)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function journalFieldLabel(name: string) {
  const labels: Record<string, string> = {
    assigned_to_id: "Assignee",
    category_id: "Category",
    due_date: "Due date",
    estimated_hours: "Estimated hours",
    priority_id: "Priority",
    project_id: "Project",
    start_date: "Start date",
    status_id: "Status",
    tracker_id: "Tracker",
  };
  if (labels[name]) return labels[name];
  if (/^cf_\d+$/.test(name)) return `Custom field ${name.slice(3)}`;
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toLocaleUpperCase("en"));
}

function journalFieldValue(
  value: unknown,
  fieldName: string,
  statuses: RedmineIssueStatus[],
  assigneeNames: Record<string, string>,
) {
  if (value === null || value === undefined || value === "") return "Not set";
  if (fieldName === "status_id") {
    const status = statuses.find(({ id }) => String(id) === String(value));
    if (status) return status.name;
  }
  if (fieldName === "assigned_to_id") {
    const userId = String(value);
    if (userId === "0") return "Not set";
    if (/^[1-9]\d*$/.test(userId)) {
      return assigneeNames[userId] ?? `Assignee #${userId}`;
    }
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  return "updated";
}

function formatJournalDetail(
  detail: RedmineJournalDetail,
  statuses: RedmineIssueStatus[],
  assigneeNames: Record<string, string>,
) {
  const oldValue = journalFieldValue(
    detail.old_value,
    detail.name,
    statuses,
    assigneeNames,
  );
  const newValue = journalFieldValue(
    detail.new_value,
    detail.name,
    statuses,
    assigneeNames,
  );
  const label = journalFieldLabel(detail.name);
  return `${label} changed from ${oldValue} to ${newValue}`;
}

function sortIssueJournals(journals: RedmineIssueJournal[]) {
  return [...journals].sort((left, right) => {
    const timeDifference =
      Date.parse(left.created_on) - Date.parse(right.created_on);
    return timeDifference || left.id - right.id;
  });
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

function sortTaskIssues(
  issues: RedmineIssue[],
  { column, direction }: TaskSortConfig,
) {
  const multiplier = direction === "asc" ? 1 : -1;
  return [...issues].sort((left, right) => {
    let comparison: number;
    if (column === "status") {
      comparison = left.status.name.localeCompare(
        right.status.name,
        undefined,
        {
          sensitivity: "base",
        },
      );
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

    return comparison === 0 ? left.id - right.id : comparison * multiplier;
  });
}

export default function Home() {
  const [allIssues, setAllIssues] = useState<RedmineIssue[]>([]);
  const [redmineBaseUrl, setRedmineBaseUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [liveError, setLiveError] = useState("");
  const [dashboardTab, setDashboardTab] =
    useState<DashboardTaskTab>("support");
  const [taskSearch, setTaskSearch] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [snapshotComplete, setSnapshotComplete] = useState(false);
  const [chartStartDate, setChartStartDate] = useState("");
  const [chartEndDate, setChartEndDate] = useState("");
  const [chartRangeCustomized, setChartRangeCustomized] = useState(false);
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
  const [journalAssigneeNames, setJournalAssigneeNames] = useState<
    Record<string, string>
  >({});
  const [sortConfig, setSortConfig] = useState<TaskSortConfig | null>({
    column: "updated",
    direction: "desc",
  });
  const [savingIssueId, setSavingIssueId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const taskDialogRef = useRef<HTMLDialogElement | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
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
    const initializeDefaultRange = () => {
      if (!chartRangeCustomized) {
        const today = getCurrentJakartaDateKey();
        setChartStartDate(getMonthStartDateKey(today));
        setChartEndDate(getMonthEndDateKey(today));
      }
      timer = window.setTimeout(
        initializeDefaultRange,
        millisecondsUntilJakartaMidnight(),
      );
    };
    const initialTimer = window.setTimeout(initializeDefaultRange, 0);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearTimeout(timer);
    };
  }, [chartRangeCustomized]);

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

  const dashboardTabCounts = useMemo(
    () => {
      const statuses = statusOptions ?? [];
      const supportIssues = getDashboardTabIssues(
        allIssues,
        "support",
        statuses,
      );
      const enhancementIssues = getDashboardTabIssues(
        allIssues,
        "enhancement",
        statuses,
      );
      const bugFixIssues = getDashboardTabIssues(
        allIssues,
        "bug-fix",
        statuses,
      );

      return {
        support: getDashboardActiveTaskCount(
          "support",
          supportIssues,
          statuses,
        ),
        enhancement: getDashboardActiveTaskCount(
          "enhancement",
          enhancementIssues,
          statuses,
        ),
        "bug-fix": getDashboardActiveTaskCount(
          "bug-fix",
          bugFixIssues,
          statuses,
        ),
        team: getDashboardTabIssues(allIssues, "team", statuses).length,
        all: getDashboardTabIssues(allIssues, "all", statuses).length,
      };
    },
    [allIssues, statusOptions],
  );
  const visibleDashboardTabs = DASHBOARD_TABS;
  const activeDashboardTab = dashboardTab;

  const tabIssues = useMemo(
    () =>
      sortIssues(
        getDashboardTabIssues(
          allIssues,
          activeDashboardTab,
          statusOptions ?? [],
        ),
      ),
    [activeDashboardTab, allIssues, statusOptions],
  );
  const normalizedTaskSearch = taskSearch.trim().toLocaleLowerCase("en");
  const searchedIssues = useMemo(() => {
    if (!normalizedTaskSearch) return tabIssues;
    return tabIssues.filter((issue) =>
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
  }, [normalizedTaskSearch, tabIssues]);
  const sortedIssues = useMemo(
    () =>
      sortConfig ? sortTaskIssues(searchedIssues, sortConfig) : searchedIssues,
    [searchedIssues, sortConfig],
  );
  const statusSections = useMemo(
    () =>
      activeDashboardTab === "all" || activeDashboardTab === "team"
        ? []
        : getDashboardStatusSections(
            activeDashboardTab,
            sortedIssues,
            statusOptions ?? [],
          ),
    [activeDashboardTab, sortedIssues, statusOptions],
  );
  const categoryRows = useMemo(
    () =>
      statusSections.flatMap((section) =>
        section.issues.map((issue) => ({
          sectionId: section.id,
          issue,
        })),
      ),
    [statusSections],
  );
  const pageableRows =
    activeDashboardTab === "all" || activeDashboardTab === "team"
      ? sortedIssues.map((issue) => ({ sectionId: null, issue }))
      : categoryRows;
  const lastPage = Math.max(1, Math.ceil(pageableRows.length / pageSize));
  const currentPage = Math.min(
    activeDashboardTab === dashboardTab ? page : 1,
    lastPage,
  );
  const pageRows = useMemo(
    () =>
      pageableRows.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize,
      ),
    [currentPage, pageSize, pageableRows],
  );
  const issues =
    activeDashboardTab === "all" || activeDashboardTab === "team"
      ? pageRows.map(({ issue }) => issue)
      : [];
  const paginatedSections = useMemo(
    () => {
      const visibleSections = statusSections.flatMap((section) => {
        const visibleIssues = pageRows
          .filter((row) => row.sectionId === section.id)
          .map(({ issue }) => issue);
        return visibleIssues.length > 0
          ? [{ ...section, visibleIssues }]
          : [];
      });

      return visibleSections.map((section, index) => ({
        ...section,
        rowSlots:
          section.visibleIssues.length +
          (index === visibleSections.length - 1
            ? pageSize - pageRows.length
            : 0),
      }));
    },
    [pageRows, pageSize, statusSections],
  );
  const expandedIssue =
    expandedIssueId === null
      ? null
      : (allIssues.find(({ id }) => id === expandedIssueId) ?? null);
  const expandedIssueMetadata = expandedIssue
    ? getIssueMetadata(expandedIssue)
    : null;
  const expandedIssueTransitions = expandedIssue
    ? getStatusTransitions(expandedIssue, statusOptions ?? [])
    : { statuses: [], missing: [] };
  const expandedIssueIsTeam =
    expandedIssue !== null && issueIsAssignedToTeam(expandedIssue);
  const expandedIssueJournals = expandedIssue
    ? sortIssueJournals(expandedIssue.journals ?? [])
    : [];
  const hasMore = currentPage < lastPage;
  const pageRangeStart =
    pageableRows.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const pageRangeEnd = Math.min(currentPage * pageSize, pageableRows.length);
  const chartRangeDayCount = getInclusiveDateCount(
    chartStartDate,
    chartEndDate,
  );
  const chartRangeIsValid =
    chartRangeDayCount >= MIN_CHART_RANGE_DAYS &&
    chartRangeDayCount <= MAX_CHART_RANGE_DAYS;
  const dailyTaskCounts = useMemo(
    () =>
      chartRangeIsValid
        ? buildDailyTaskCounts(allIssues, chartStartDate, chartEndDate)
        : [],
    [allIssues, chartEndDate, chartRangeIsValid, chartStartDate],
  );
  const dailyChartGeometry = useMemo(
    () => getDailyChartGeometry(dailyTaskCounts),
    [dailyTaskCounts],
  );
  const chartAssigneeTotal = dailyTaskCounts.reduce(
    (total, { assigneeCount }) => total + assigneeCount,
    0,
  );
  const chartFollowUpByTotal = dailyTaskCounts.reduce(
    (total, { followUpByCount }) => total + followUpByCount,
    0,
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
    resetTablePages();
  }

  function resetTablePages() {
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

  function renderTableColumnGroup() {
    return (
      <colgroup>
        <col style={{ width: "43%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "12%" }} />
        <col style={{ width: "10%" }} />
        <col style={{ width: "10%" }} />
        <col style={{ width: "9%" }} />
        <col style={{ width: "3%" }} />
      </colgroup>
    );
  }

  function renderTaskTableHeader() {
    return (
      <div
        className="ticket-table-wrap ticket-table-header-wrap"
        role="region"
        aria-label="Sortable task columns"
        tabIndex={0}
      >
        <table className="ticket-table ticket-table-header">
          {renderTableColumnGroup()}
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
        </table>
      </div>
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
      if (
        !isRecord(payload) ||
        !isRedmineIssue(payload.issue) ||
        !isStringRecord(payload.journalAssigneeNames)
      ) {
        throw new Error("Redmine returned invalid issue details.");
      }
      if (issueDetailsRequest.current !== request) return;
      setJournalAssigneeNames(payload.journalAssigneeNames);

      const currentIssue =
        allIssuesRef.current.find(({ id }) => id === issue.id) ?? issue;
      const enrichedIssue: RedmineIssue = {
        ...currentIssue,
        ...payload.issue,
        attachments: payload.issue.attachments ?? [],
        relations: payload.issue.relations ?? [],
        journals: payload.issue.journals ?? [],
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

  function toggleIssueDetails(issue: RedmineIssue) {
    return async (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (expandedIssueId === issue.id) {
        closeIssueDetails();
        return;
      }

      issueDetailsRequest.current?.controller.abort();
      detailTriggerRef.current = event.currentTarget;
      const request: IssueDetailsRequest = {
        issueId: issue.id,
        controller: new AbortController(),
      };
      issueDetailsRequest.current = request;
      setExpandedIssueId(issue.id);
      setIssueDetailsLoading(true);
      setIssueDetailsError("");
      setJournalAssigneeNames({});
      setSaveError("");
      void loadIssueDetails(issue, request);
      if (issueIsAssignedToTeam(issue)) return;
      try {
        await loadStatusOptions();
      } catch {
        return;
      }
    };
  }

  async function saveIssue(issue: RedmineIssue, targetStatus: RedmineIssueStatus) {
    if (issueIsAssignedToTeam(issue)) {
      setSaveError(`Tasks assigned to ${REDMINE_TEAM_GROUP_NAME} are read-only.`);
      return;
    }

    const selectedStatus = getStatusTransitions(
      issue,
      statusOptions ?? [],
    ).statuses.find((status) => status.id === targetStatus.id);
    if (!selectedStatus) {
      setSaveError("This status action is not available for this task.");
      return;
    }

    setSavingIssueId(issue.id);
    setSaveError("");

    try {
      const response = await fetch(`/api/issues/${issue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statusId: selectedStatus.id,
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
      setLastUpdated(updatedIssue.updated_on);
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

  function renderTaskTable(
    tableIssues: RedmineIssue[],
    sectionLabel: string,
    emptyMessage: string,
    includeHeader = true,
    rowSlots = 0,
  ) {
    return (
      <div
        className="ticket-table-wrap"
        role="region"
        aria-label={`Tasks in ${sectionLabel}`}
        tabIndex={0}
      >
        <table className="ticket-table">
          {renderTableColumnGroup()}
          {includeHeader && (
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
          )}
          <tbody>
            {loading && tableIssues.length === 0 ? (
              <tr>
                <td className="empty-cell loading-cell" colSpan={7}>
                  <span className="table-loader" role="status">
                    <span className="table-spinner" />
                    <span>Loading all task data...</span>
                  </span>
                </td>
              </tr>
            ) : tableIssues.length === 0 ? (
              <tr>
                <td className="empty-cell" colSpan={7}>
                  {error
                    ? "Tasks could not be loaded. Check the Redmine connection and try again."
                    : normalizedTaskSearch
                      ? loading
                        ? "No matching tasks have loaded yet. Results may appear as the snapshot continues loading."
                        : `No tasks match “${taskSearch.trim()}” in ${sectionLabel}.`
                      : emptyMessage}
                </td>
              </tr>
            ) : (
              tableIssues.map((issue) => (
                <tr key={issue.id}>
                  <td>
                    <div className="ticket-cell">
                      <button
                        className="ticket-title-link"
                        type="button"
                        aria-label={`Open details for task ${issue.id}: ${issue.subject}`}
                        aria-haspopup="dialog"
                        aria-expanded={expandedIssueId === issue.id}
                        onClick={toggleIssueDetails(issue)}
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
                    {issue.due_date ? formatDate(issue.due_date) : "—"}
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
            {Array.from(
              {
                length: Math.max(
                  0,
                  rowSlots -
                    tableIssues.length -
                    (tableIssues.length === 0 && rowSlots > 0 ? 1 : 0),
                ),
              },
              (_, index) => (
                <tr
                  className="empty-placeholder-row"
                  key={`empty-${index}`}
                  aria-hidden="true"
                >
                  <td colSpan={7} />
                </tr>
              ),
            )}
          </tbody>
        </table>
        {(loading || refreshing) && tableIssues.length > 0 && (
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
    );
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

          {notificationPermissionChecked &&
            notificationPermission !== "granted" && (
              <div
                className={`notice notification-alert ${
                  notificationPermission === "default"
                    ? "info-notice"
                    : "warning-notice"
                }`}
                role={
                  notificationPermissionError ||
                  notificationPermission !== "default"
                    ? "alert"
                    : "status"
                }
              >
                <div className="notification-alert-copy">
                  {notificationPermission === "default" ? (
                    <span>
                      Desktop notifications are off. Enable them to receive
                      task alerts while this dashboard is open.
                    </span>
                  ) : notificationPermission === "denied" ? (
                    <span>
                      Notifications are blocked in this browser. Change this
                      site&apos;s permissions in your browser settings to enable
                      them.
                    </span>
                  ) : (
                    <span>
                      This browser does not support desktop notifications.
                    </span>
                  )}
                  {notificationPermissionError && (
                    <span>{notificationPermissionError}</span>
                  )}
                </div>
                {notificationPermission === "default" && (
                  <button
                    className="button notification-cta"
                    type="button"
                    onClick={() => void requestNotificationPermission()}
                  >
                    <Icon name="bell" size={16} />
                    Enable desktop notifications
                  </button>
                )}
              </div>
            )}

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
                      resetTablePages();
                    }}
                  />
                  {taskSearch && (
                    <button
                      className="task-search-clear"
                      type="button"
                      aria-label="Clear task search"
                      onClick={() => {
                        setTaskSearch("");
                        resetTablePages();
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {loading && searchedIssues.length > 0 && (
              <div className="notice info-notice" role="status">
                Showing tasks as they arrive. Category counts will be complete
                when the full snapshot finishes loading.
              </div>
            )}
            {error && (
              <div className="notice error-notice" role="alert">
                <Icon name="alert" size={17} />
                <span>
                  {error}
                  {searchedIssues.length > 0 && lastUpdated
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
                {visibleDashboardTabs.map(({ value, label }) => (
                  <button
                    className={`filter-tab ${activeDashboardTab === value ? "active" : ""}`}
                    key={value}
                    onClick={() => {
                      setDashboardTab(value);
                      resetTablePages();
                      setError("");
                    }}
                    role="tab"
                    aria-selected={activeDashboardTab === value}
                    type="button"
                  >
                    {label}{" "}
                    <span className="filter-tab-count">
                      ({dashboardTabCounts[value]})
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
            {activeDashboardTab === "all" || activeDashboardTab === "team" ? (
              renderTaskTable(
                issues,
                activeDashboardTab === "team" ? "Team" : "All",
                "No tasks found in this tab.",
                true,
                pageSize,
              )
            ) : (
              <>
                {renderTaskTableHeader()}
                <div className="status-task-sections">
                  {paginatedSections.length > 0 ? (
                    paginatedSections.map((section) => (
                      <section
                        className="status-task-section"
                        key={section.id}
                        aria-labelledby={`${section.id}-heading`}
                      >
                        <div className="status-task-section-heading">
                          <h3 id={`${section.id}-heading`}>{section.label}</h3>
                          <span className="status-task-section-count">
                            {section.issues.length}
                          </span>
                        </div>
                        {renderTaskTable(
                          section.visibleIssues,
                          section.label,
                          "No tasks in this section.",
                          false,
                          section.rowSlots,
                        )}
                      </section>
                    ))
                  ) : (
                    <section className="status-task-section">
                      <div className="status-task-section-heading">
                        <h3>No matching tasks</h3>
                      </div>
                      {renderTaskTable(
                        [],
                        activeDashboardTab,
                        "No tasks found in this tab.",
                        false,
                        pageSize,
                      )}
                    </section>
                  )}
                </div>
              </>
            )}
            <div className="table-footer">
              <div className="pagination-controls">
                <label className="page-size-control">
                  Rows per page
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      resetTablePages();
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
                <span className="page-number">
                  Page {currentPage} of {lastPage}
                </span>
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
                  ? `Showing ${pageRangeStart}–${pageRangeEnd} of ${pageableRows.length} rows`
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
                    <section className="issue-summary">
                      <p className="issue-summary-byline">
                        {expandedIssue.author
                          ? `Added by ${expandedIssue.author.name} ${relativeTime(expandedIssue.created_on)}. `
                          : `Added ${relativeTime(expandedIssue.created_on)}. `}
                        Updated {relativeTime(expandedIssue.updated_on)}.
                      </p>
                      {expandedIssueMetadata && (
                        <div className="issue-metadata-grid">
                          <dl className="issue-metadata-column">
                            {expandedIssueMetadata.left.map(
                              ({ label, value }) => (
                                <div
                                  className="issue-metadata-item"
                                  key={label}
                                >
                                  <dt>{label}</dt>
                                  <dd>{value}</dd>
                                </div>
                              ),
                            )}
                          </dl>
                          <dl className="issue-metadata-column">
                            {expandedIssueMetadata.right.map(
                              ({ label, value }) => (
                                <div
                                  className="issue-metadata-item"
                                  key={label}
                                >
                                  <dt>{label}</dt>
                                  <dd>{value}</dd>
                                </div>
                              ),
                            )}
                          </dl>
                        </div>
                      )}
                    </section>
                    <div className="detail-overview">
                      <div className="detail-main">
                        <section className="detail-section">
                          <div className="detail-eyebrow">DESCRIPTION</div>
                          <div className="description-content">
                            {expandedIssue.description?.trim() ||
                              "This task has no description."}
                          </div>
                        </section>
                        <section className="detail-section">
                          <div className="detail-eyebrow">FILES</div>
                          {issueDetailsLoading ? (
                            <p className="detail-empty">Loading files...</p>
                          ) : expandedIssue.attachments?.length ? (
                            <ul className="detail-list attachment-list">
                              {expandedIssue.attachments.map((attachment) => {
                                const href = getTrustedRedmineUrl(
                                  attachment.content_url,
                                  redmineBaseUrl,
                                );
                                return (
                                  <li key={attachment.id}>
                                    {href ? (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        {attachment.filename}
                                      </a>
                                    ) : (
                                      <span>{attachment.filename}</span>
                                    )}
                                    {formatFileSize(attachment.filesize) && (
                                      <span className="detail-muted">
                                        {formatFileSize(attachment.filesize)}
                                      </span>
                                    )}
                                    {attachment.author && (
                                      <span className="detail-muted">
                                        {attachment.author.name}
                                      </span>
                                    )}
                                    {attachment.created_on && (
                                      <time
                                        className="detail-muted"
                                        dateTime={attachment.created_on}
                                      >
                                        {relativeTime(attachment.created_on)}
                                      </time>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="detail-empty">No files attached.</p>
                          )}
                        </section>
                        <section className="detail-section">
                          <div className="detail-eyebrow">RELATED ISSUES</div>
                          {expandedIssue.relations?.length ? (
                            <ul className="detail-list related-issue-list">
                              {expandedIssue.relations.map((relation) => {
                                const relatedIssueId =
                                  relation.issue_id === expandedIssue.id
                                    ? relation.issue_to_id
                                    : relation.issue_id;
                                const href = redmineBaseUrl
                                  ? issueUrl(redmineBaseUrl, relatedIssueId)
                                  : null;
                                return (
                                  <li key={relation.id}>
                                    {href ? (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        Task #{relatedIssueId}
                                      </a>
                                    ) : (
                                      <span>Task #{relatedIssueId}</span>
                                    )}
                                    <span className="detail-muted">
                                      {relation.relation_type.replace(
                                        /_/g,
                                        " ",
                                      )}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="detail-empty">
                              No related issues.
                            </p>
                          )}
                        </section>
                      </div>
                      <aside className="detail-actions">
                        <div className="detail-eyebrow">CURRENT STATUS</div>
                        <span
                          className={`status-pill ${statusTone(expandedIssue.status.name)}`}
                        >
                          <span className="status-dot" />
                          {expandedIssue.status.name}
                        </span>
                        {expandedIssueIsTeam ? (
                          <p className="detail-empty">
                            Tasks assigned to {REDMINE_TEAM_GROUP_NAME} are
                            read-only.
                          </p>
                        ) : (
                          <>
                            {expandedIssueTransitions.statuses.length > 0 && (
                              <div className="status-actions">
                                <div className="detail-eyebrow">
                                  UPDATE STATUS
                                </div>
                                {expandedIssueTransitions.statuses.map(
                                  (status) => (
                                    <button
                                      className="status-action-button"
                                      type="button"
                                      key={status.id}
                                      disabled={
                                        issueDetailsLoading ||
                                        statusOptionsLoading ||
                                        savingIssueId === expandedIssue.id
                                      }
                                      onClick={() =>
                                        void saveIssue(expandedIssue, status)
                                      }
                                    >
                                      {savingIssueId === expandedIssue.id
                                        ? "Updating..."
                                        : status.name}
                                      <span aria-hidden="true">→</span>
                                    </button>
                                  ),
                                )}
                              </div>
                            )}
                            {statusOptionsLoading && (
                              <p className="detail-empty" role="status">
                                Loading status actions...
                              </p>
                            )}
                            {statusOptionsError && (
                              <div
                                className="detail-feedback error"
                                role="alert"
                              >
                                {statusOptionsError}
                              </div>
                            )}
                            {!statusOptionsLoading &&
                              expandedIssueTransitions.missing.length > 0 && (
                                <div
                                  className="detail-feedback error"
                                  role="alert"
                                >
                                  Redmine is missing these statuses:{" "}
                                  {expandedIssueTransitions.missing.join(", ")}.
                                </div>
                              )}
                            {saveError && (
                              <div
                                className="detail-feedback error"
                                role="alert"
                              >
                                {saveError}
                              </div>
                            )}
                          </>
                        )}
                      </aside>
                    </div>
                    <section className="history-section">
                      <div className="detail-eyebrow">HISTORY</div>
                      {issueDetailsLoading ? (
                        <p className="detail-empty">Loading history...</p>
                      ) : expandedIssueJournals.length > 0 ? (
                        <div className="history-list">
                          {expandedIssueJournals.map((journal) => {
                            const changes = (journal.details ?? []).map(
                              (detail) =>
                                formatJournalDetail(
                                  detail,
                                  statusOptions ?? [],
                                  journalAssigneeNames,
                                ),
                            );
                            return (
                              <article
                                className="history-entry"
                                key={journal.id}
                              >
                                <div className="history-entry-heading">
                                  <strong>
                                    Updated by {journal.user.name}
                                  </strong>
                                  <time dateTime={journal.created_on}>
                                    {relativeTime(journal.created_on)}
                                  </time>
                                </div>
                                {changes.length > 0 && (
                                  <ul className="history-changes">
                                    {changes.map((change, index) => (
                                      <li key={`${journal.id}-${index}`}>
                                        {change}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {journal.notes && (
                                  <p className="history-note">
                                    {journal.notes}
                                  </p>
                                )}
                                {changes.length === 0 && !journal.notes && (
                                  <p className="detail-empty">
                                    No field changes recorded.
                                  </p>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="detail-empty">No history available.</p>
                      )}
                    </section>
                    {issueDetailsError && (
                      <div className="detail-feedback error" role="alert">
                        {issueDetailsError}
                      </div>
                    )}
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
                <h2 id="weekly-chart-heading">Task activity by day</h2>
                <p>
                  Assignee and Follow Up By · overlapping tasks count in both ·
                  Jakarta time
                </p>
              </div>
              <div className="weekly-chart-controls">
                <label className="weekly-chart-date-filter">
                  <span>From</span>
                  <input
                    type="date"
                    aria-label="Chart start date"
                    value={chartStartDate}
                    min={
                      chartEndDate
                        ? addDaysToDateKey(
                            chartEndDate,
                            -(MAX_CHART_RANGE_DAYS - 1),
                          )
                        : undefined
                    }
                    max={
                      chartEndDate
                        ? addDaysToDateKey(
                            chartEndDate,
                            -(MIN_CHART_RANGE_DAYS - 1),
                          )
                        : undefined
                    }
                    onChange={(event) => {
                      setChartRangeCustomized(true);
                      setChartStartDate(event.target.value);
                    }}
                    disabled={!chartStartDate || !chartEndDate}
                  />
                </label>
                <label className="weekly-chart-date-filter">
                  <span>To</span>
                  <input
                    type="date"
                    aria-label="Chart end date"
                    value={chartEndDate}
                    min={
                      chartStartDate
                        ? addDaysToDateKey(
                            chartStartDate,
                            MIN_CHART_RANGE_DAYS - 1,
                          )
                        : undefined
                    }
                    max={
                      chartStartDate
                        ? addDaysToDateKey(
                            chartStartDate,
                            MAX_CHART_RANGE_DAYS - 1,
                          )
                        : undefined
                    }
                    onChange={(event) => {
                      setChartRangeCustomized(true);
                      setChartEndDate(event.target.value);
                    }}
                    disabled={!chartStartDate || !chartEndDate}
                  />
                </label>
              </div>
            </div>
            <p className="weekly-chart-range-hint">
              Select a date range from 7 to 31 days. Defaults to the current
              calendar month.
            </p>
            {!snapshotComplete || !chartStartDate || !chartEndDate ? (
              <div className="weekly-chart-empty" role="status">
                {error
                  ? "The chart will be available when task data has loaded."
                  : "Loading task history for the chart..."}
              </div>
            ) : !chartRangeIsValid ? (
              <div className="weekly-chart-empty" role="status">
                Select a date range from 7 to 31 days to display the chart.
              </div>
            ) : (
              <figure className="weekly-chart-figure">
                <svg
                  className="weekly-chart-svg"
                  style={{ minWidth: `${dailyChartGeometry.width}px` }}
                  viewBox={`0 0 ${dailyChartGeometry.width} 255`}
                  role="img"
                  aria-labelledby="weekly-chart-svg-title weekly-chart-svg-description"
                >
                  <title id="weekly-chart-svg-title">
                    Daily task activity for Assignee and Follow Up By
                  </title>
                  <desc id="weekly-chart-svg-description">
                    {`Assignee: ${dailyTaskCounts
                      .map(
                        ({ date, assigneeCount }) =>
                          `${formatChartDate(date, { month: "long", day: "numeric" })}: ${assigneeCount}`,
                      )
                      .join(", ")}. Follow Up By: ${dailyTaskCounts
                      .map(
                        ({ date, followUpByCount }) =>
                          `${formatChartDate(date, { month: "long", day: "numeric" })}: ${followUpByCount}`,
                      )
                      .join(", ")}.`}
                  </desc>
                  {dailyChartGeometry.tickValues.map(({ value, y }) => (
                    <g key={value}>
                      <line
                        className="weekly-chart-gridline"
                        x1="52"
                        x2={dailyChartGeometry.width - 28}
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
                  {dailyChartGeometry.assigneeBars.map((bar) => (
                    <rect
                      className="weekly-chart-bar weekly-chart-bar-assignee"
                      key={`assignee-${bar.date}`}
                      x={bar.x}
                      y={bar.y}
                      width={bar.width}
                      height={bar.height}
                      rx="2"
                    >
                      <title>
                        {`Assignee · ${formatChartDate(bar.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}: ${bar.count} ${bar.count === 1 ? "task" : "tasks"}`}
                      </title>
                    </rect>
                  ))}
                  {dailyChartGeometry.followUpByBars.map((bar) => (
                    <rect
                      className="weekly-chart-bar weekly-chart-bar-follow-up"
                      key={`follow-up-${bar.date}`}
                      x={bar.x}
                      y={bar.y}
                      width={bar.width}
                      height={bar.height}
                      rx="2"
                    >
                      <title>
                        {`Follow Up By · ${formatChartDate(bar.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}: ${bar.count} ${bar.count === 1 ? "task" : "tasks"}`}
                      </title>
                    </rect>
                  ))}
                  {dailyChartGeometry.datePoints.map(({ date, x }) => (
                    <text
                      className="weekly-chart-date"
                      key={date}
                      x={x}
                      y="230"
                      textAnchor="middle"
                    >
                      {formatChartDate(date, { day: "numeric" })}
                    </text>
                  ))}
                </svg>
                <div
                  className="weekly-chart-legend"
                  role="list"
                  aria-label="Chart legend"
                >
                  <span role="listitem">
                    <span
                      className="weekly-chart-legend-mark assignee"
                      aria-hidden="true"
                    />
                    Assignee
                  </span>
                  <span role="listitem">
                    <span
                      className="weekly-chart-legend-mark follow-up"
                      aria-hidden="true"
                    />
                    Follow Up By
                  </span>
                </div>
                <figcaption className="weekly-chart-caption">
                  <span>
                    {formatChartDate(chartStartDate, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}{" "}
                    –{" "}
                    {formatChartDate(chartEndDate, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                  <span>Assignee: {chartAssigneeTotal} tasks</span>
                  <span>Follow Up By: {chartFollowUpByTotal} tasks</span>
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
