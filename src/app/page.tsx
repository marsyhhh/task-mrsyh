"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  isRecord,
  isRedmineIssue,
  isRedmineIssueBucketCounts,
  isRedmineIssueStatusesResponse,
  isRedmineIssuesResponse,
  issueUrl,
  type RedmineIssueBucket,
  type RedmineIssue,
  type RedmineIssueBucketCounts,
  type RedmineIssueStatus,
} from "@/lib/redmine";

const REDMINE_TARGET_USER_NAME = "Marsyah Fajar Muharam";
const REDMINE_FOLLOW_UP_FIELD_ID = 11;
const SUMMARY_TIME_ZONE = "Asia/Jakarta";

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

type TrackedIssueRequest = {
  key: string;
  controller: AbortController;
  promise: Promise<boolean>;
};

interface DailySummary {
  date: string;
  tasksCreatedToday: number;
  openTasks: number;
  highPriorityTasks: number;
  closedTasks: number;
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

function issueMatchesBucket(issue: RedmineIssue, bucket: RedmineIssueBucket) {
  const status = issue.status.name.trim().toLocaleLowerCase("en");
  if (bucket === "new-task") {
    return (
      issueIsAssignedToTarget(issue) &&
      ["new", "in progress", "pending"].includes(status)
    );
  }
  if (bucket === "ready-to-test") return status === "ready to test";
  if (bucket === "deploy") return ["deploy", "deployed"].includes(status);
  if (bucket === "completed") return status === "closed";
  return issueIsOwnedByTarget(issue);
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

function isDailySummary(value: unknown): value is DailySummary {
  return (
    isRecord(value) &&
    typeof value.date === "string" &&
    typeof value.tasksCreatedToday === "number" &&
    typeof value.openTasks === "number" &&
    typeof value.highPriorityTasks === "number" &&
    typeof value.closedTasks === "number"
  );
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
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
  }).format(date);
}

export default function Home() {
  const [issues, setIssues] = useState<RedmineIssue[]>([]);
  const [redmineBaseUrl, setRedmineBaseUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [liveError, setLiveError] = useState("");
  const [bucket, setBucket] = useState<RedmineIssueBucket>("new-task");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [issueCounts, setIssueCounts] =
    useState<RedmineIssueBucketCounts | null>(null);
  const [countsError, setCountsError] = useState("");
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [summaryError, setSummaryError] = useState("");
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >("default");
  const [permissionPromptAttempted, setPermissionPromptAttempted] =
    useState(false);
  const [liveConnection, setLiveConnection] = useState<
    "connecting" | "connected" | "reconnecting"
  >("connecting");
  const [lastUpdated, setLastUpdated] = useState("");
  const [expandedIssueId, setExpandedIssueId] = useState<number | null>(null);
  const [statusOptions, setStatusOptions] = useState<
    RedmineIssueStatus[] | null
  >(null);
  const [statusOptionsLoading, setStatusOptionsLoading] = useState(false);
  const [statusOptionsError, setStatusOptionsError] = useState("");
  const [selectedStatusId, setSelectedStatusId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [savingIssueId, setSavingIssueId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const activeDataKey = useRef<string | null>(null);
  const issueListRequest = useRef<TrackedIssueRequest | null>(null);
  const issueCountsRequest = useRef<Promise<void> | null>(null);
  const statusRequest = useRef<Promise<RedmineIssueStatus[]> | null>(null);
  const summaryRequest = useRef<Promise<void> | null>(null);
  const permissionRequestStarted = useRef(false);
  const issuesRef = useRef(issues);
  const activeViewRef = useRef({ bucket, page, pageSize });
  const notificationPermissionRef = useRef(notificationPermission);
  const dailySummaryRef = useRef(dailySummary);

  useEffect(() => {
    issuesRef.current = issues;
    activeViewRef.current = { bucket, page, pageSize };
    notificationPermissionRef.current = notificationPermission;
    dailySummaryRef.current = dailySummary;
  }, [bucket, dailySummary, issues, notificationPermission, page, pageSize]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!("Notification" in window)) {
        setNotificationPermission("unsupported");
        return;
      }

      const currentPermission = Notification.permission;
      setNotificationPermission(currentPermission);
      if (currentPermission !== "default" || permissionRequestStarted.current) {
        return;
      }

      permissionRequestStarted.current = true;
      setPermissionPromptAttempted(true);
      void Notification.requestPermission()
        .then((permission) => {
          if (!cancelled) setNotificationPermission(permission);
        })
        .catch(() => {
          if (!cancelled) setNotificationPermission("default");
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const fetchIssues = useCallback(
    (manualRefresh = false): Promise<boolean> => {
      const key = `${bucket}:${page}:${pageSize}`;
      const currentRequest = issueListRequest.current;
      if (
        currentRequest?.key === key &&
        !currentRequest.controller.signal.aborted
      ) {
        return currentRequest.promise;
      }
      currentRequest?.controller.abort();

      const controller = new AbortController();
      const request = (async () => {
        const keyChanged = activeDataKey.current !== key;
        if (keyChanged) {
          activeDataKey.current = key;
          issuesRef.current = [];
          setIssues([]);
          setHasMore(false);
          setError("");
          setExpandedIssueId(null);
          setRefreshing(false);
          setLoading(true);
        } else if (manualRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        try {
          const searchParams = new URLSearchParams({
            bucket,
            page: String(page),
            pageSize: String(pageSize),
          });
          const response = await fetch(`/api/issues?${searchParams}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const payload: unknown = await response.json();

          if (!response.ok) {
            const message =
              typeof payload === "object" &&
              payload !== null &&
              "error" in payload &&
              typeof payload.error === "string"
                ? payload.error
                : "Tasks could not be loaded.";
            throw new Error(message);
          }

          if (!isRedmineIssuesResponse(payload)) {
            throw new Error(
              "The application returned an invalid task response.",
            );
          }
          const data = payload;
          issuesRef.current = data.issues;
          setIssues(data.issues);
          setHasMore(data.hasMore);
          setRedmineBaseUrl(data.redmineBaseUrl);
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
          if (issueListRequest.current?.controller === controller) {
            issueListRequest.current = null;
            setLoading(false);
            setRefreshing(false);
          }
        }
      })();

      issueListRequest.current = { key, controller, promise: request };
      return request;
    },
    [bucket, page, pageSize],
  );

  useEffect(() => {
    void fetchIssues();
    return () => {
      if (issueListRequest.current?.key === `${bucket}:${page}:${pageSize}`) {
        issueListRequest.current.controller.abort();
      }
    };
  }, [bucket, fetchIssues, page, pageSize]);

  const fetchIssueCounts = useCallback((forceRefresh = false) => {
    if (issueCountsRequest.current) return issueCountsRequest.current;

    const request = (async () => {
      try {
        const endpoint = forceRefresh
          ? "/api/issue-counts?refresh=1"
          : "/api/issue-counts";
        const response = await fetch(endpoint, { cache: "no-store" });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : "Task counts could not be loaded.";
          throw new Error(message);
        }
        if (!isRecord(payload) || !isRedmineIssueBucketCounts(payload.counts)) {
          throw new Error("The application returned invalid task counts.");
        }
        setIssueCounts(payload.counts);
        setCountsError("");
      } catch (caught) {
        setCountsError(
          caught instanceof Error
            ? caught.message
            : "Task counts could not be loaded.",
        );
      }
    })();

    const trackedRequest = request.finally(() => {
      if (issueCountsRequest.current === trackedRequest) {
        issueCountsRequest.current = null;
      }
    });
    issueCountsRequest.current = trackedRequest;
    return trackedRequest;
  }, []);

  useEffect(() => {
    void fetchIssueCounts();
  }, [fetchIssueCounts]);

  const fetchDailySummary = useCallback(() => {
    if (summaryRequest.current) return summaryRequest.current;

    const request = (async () => {
      try {
        const response = await fetch("/api/summary", { cache: "no-store" });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : "Today's task summary could not be loaded.";
          throw new Error(message);
        }
        if (!isDailySummary(payload)) {
          throw new Error("The application returned an invalid daily summary.");
        }
        setDailySummary(payload);
        setSummaryError("");
      } catch (caught) {
        setSummaryError(
          caught instanceof Error
            ? caught.message
            : "Today's task summary could not be loaded.",
        );
      }
    })();

    const trackedRequest = request.finally(() => {
      if (summaryRequest.current === trackedRequest) {
        summaryRequest.current = null;
      }
    });
    summaryRequest.current = trackedRequest;
    return trackedRequest;
  }, []);

  useEffect(() => {
    void fetchDailySummary();
  }, [fetchDailySummary]);

  useEffect(() => {
    let timer: number;
    const scheduleNextDay = () => {
      timer = window.setTimeout(() => {
        void fetchDailySummary();
        scheduleNextDay();
      }, millisecondsUntilJakartaMidnight());
    };
    scheduleNextDay();
    return () => window.clearTimeout(timer);
  }, [fetchDailySummary]);

  useEffect(() => {
    const eventSource = new EventSource("/api/events");
    eventSource.onopen = () => {
      setLiveConnection("connected");
      setLiveError("");
    };
    eventSource.onerror = () => setLiveConnection("reconnecting");
    eventSource.addEventListener("issues", (event) => {
      let payload: unknown;
      try {
        payload = JSON.parse((event as MessageEvent<string>).data);
      } catch {
        setLiveError("The live update service returned invalid data.");
        return;
      }

      if (
        !isRecord(payload) ||
        typeof payload.redmineBaseUrl !== "string" ||
        !Array.isArray(payload.issues) ||
        !payload.issues.every(isRedmineIssue)
      ) {
        setLiveError("The live update service returned invalid data.");
        return;
      }

      const changedIssues = payload.issues;
      const eventRedmineBaseUrl = payload.redmineBaseUrl;
      const activeView = activeViewRef.current;
      setLiveConnection("connected");
      setLiveError("");
      setRedmineBaseUrl(eventRedmineBaseUrl);
      setLastUpdated(new Date().toISOString());
      void fetchIssueCounts(true);
      const nextIssues = [...issuesRef.current];
      let addedIssue = false;
      for (const issue of changedIssues) {
        const index = nextIssues.findIndex(
          (current) => current.id === issue.id,
        );
        if (!issueMatchesBucket(issue, activeView.bucket)) {
          if (index >= 0) nextIssues.splice(index, 1);
          continue;
        }
        if (index >= 0) nextIssues[index] = issue;
        else if (activeView.page === 1) {
          nextIssues.unshift(issue);
          addedIssue = true;
        }
      }
      nextIssues.sort(
        (left, right) =>
          Date.parse(right.updated_on) - Date.parse(left.updated_on) ||
          right.id - left.id,
      );
      const nextPageIssues = nextIssues.slice(0, activeView.pageSize);
      issuesRef.current = nextPageIssues;
      setIssues(nextPageIssues);
      if (addedIssue && nextIssues.length > activeView.pageSize) {
        setHasMore(true);
      }

      if (notificationPermissionRef.current === "granted") {
        for (const issue of changedIssues) {
          const notification = new Notification(`Task updated #${issue.id}`, {
            body: `${issue.subject} · ${issue.status.name}`,
            tag: `redmine-issue-${issue.id}`,
          });
          notification.onclick = () => {
            window.focus();
            window.open(
              issueUrl(eventRedmineBaseUrl, issue.id),
              "_blank",
              "noopener",
            );
            notification.close();
          };
        }
      }

      const currentSummary = dailySummaryRef.current;
      if (
        currentSummary &&
        changedIssues.some(
          (issue) =>
            dateInTimeZone(issue.created_on, SUMMARY_TIME_ZONE) ===
            currentSummary.date,
        )
      ) {
        void fetchDailySummary();
      }
    });
    eventSource.addEventListener("issue-error", (event) => {
      try {
        const payload: unknown = JSON.parse(
          (event as MessageEvent<string>).data,
        );
        setLiveError(
          isRecord(payload) && typeof payload.message === "string"
            ? payload.message
            : "Redmine live updates are temporarily unavailable.",
        );
      } catch {
        setLiveError("Redmine live updates are temporarily unavailable.");
      }
    });

    return () => eventSource.close();
  }, [fetchDailySummary, fetchIssueCounts]);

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

  async function toggleIssueDetails(issue: RedmineIssue) {
    if (expandedIssueId === issue.id) {
      setExpandedIssueId(null);
      return;
    }

    setExpandedIssueId(issue.id);
    setSelectedStatusId(issue.status.id);
    setNote("");
    setSaveError("");
    setSaveMessage("");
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

      const pendingRequest = issueListRequest.current?.promise;
      if (pendingRequest) await pendingRequest;
      await fetchIssues(false);
      await fetchDailySummary();
      await fetchIssueCounts(true);
      setNote("");
      setSaveMessage(
        note.trim()
          ? "The status and public note were sent to Redmine."
          : "The status was updated in Redmine.",
      );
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
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
    } catch {
      setLiveError(
        "The browser blocked the notification permission prompt. Allow notifications in site settings.",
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
              onClick={() => {
                void fetchIssues(true);
                void fetchIssueCounts(true);
                void fetchDailySummary();
              }}
              disabled={refreshing || loading}
            >
              <span className={refreshing ? "spin" : ""}>
                <Icon name="refresh" size={16} />
              </span>
              Refresh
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
                    {redmineBaseUrl ? issues.length : "—"}
                  </span>
                </div>
                <p>Tasks assigned to you or listing you as Follow Up By.</p>
              </div>
              {notificationPermission === "default" &&
                permissionPromptAttempted && (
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
            </div>

            {summaryError && (
              <div className="notice warning-notice" role="status">
                {summaryError}
              </div>
            )}
            {countsError && (
              <div className="notice warning-notice" role="status">
                Task tab counts could not be loaded: {countsError}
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
            {notificationPermission === "granted" && (
              <div className="notice info-notice">
                Desktop notifications are enabled while the portal is open.
                Redmine is checked every 60 seconds; updates are delivered to
                this tab as soon as they are detected.
              </div>
            )}
            {error && (
              <div className="notice error-notice" role="alert">
                <Icon name="alert" size={17} />
                <span>
                  {error}
                  {issues.length > 0 && lastUpdated
                    ? ` Showing the last successfully loaded data from ${relativeTime(lastUpdated)}. The app will retry automatically.`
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
                      : error && !redmineBaseUrl
                        ? "error"
                        : ""
                  }`}
                />
                {liveConnection === "connected"
                  ? `Live updates · Redmine checked every 60 sec${lastUpdated ? ` · Updated ${relativeTime(lastUpdated)}` : ""}`
                  : liveConnection === "reconnecting"
                    ? "Reconnecting live updates..."
                    : refreshing
                      ? "Refreshing tasks..."
                      : error
                        ? "Not connected"
                        : "Connecting"}
              </div>
            </div>

            <div className="ticket-table-wrap">
              <table className="ticket-table">
                <thead>
                  <tr>
                    <th>TASK</th>
                    <th>STATUS</th>
                    <th>PRIORITY</th>
                    <th>DUE DATE</th>
                    <th>UPDATED</th>
                    <th>
                      <span className="sr-only">Open task</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading && issues.length === 0 ? (
                    <tr>
                      <td className="empty-cell loading-cell" colSpan={6}>
                        <span className="table-loader" role="status">
                          <span className="table-spinner" />
                          <span>Loading tasks...</span>
                        </span>
                      </td>
                    </tr>
                  ) : issues.length === 0 ? (
                    <tr>
                      <td className="empty-cell" colSpan={6}>
                        {error
                          ? "Tasks could not be loaded. Check the Redmine connection and try again."
                          : "No tasks found in this tab."}
                      </td>
                    </tr>
                  ) : (
                    issues.map((issue) => (
                      <Fragment key={issue.id}>
                        <tr>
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
                                onClick={() => void toggleIssueDetails(issue)}
                              >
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
                        {expandedIssueId === issue.id && (
                          <tr className="ticket-detail-row">
                            <td colSpan={6}>
                              <div className="ticket-details">
                                <section className="description-section">
                                  <div className="detail-eyebrow">
                                    DESCRIPTION
                                  </div>
                                  <div className="description-content">
                                    {issue.description?.trim() ||
                                      "This task has no description."}
                                  </div>
                                </section>
                                <form
                                  className="issue-editor"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    void saveIssue(issue);
                                  }}
                                >
                                  <div className="editor-title">
                                    Update task
                                  </div>
                                  <label className="editor-field">
                                    <span>Status</span>
                                    <select
                                      value={
                                        selectedStatusId ?? issue.status.id
                                      }
                                      onChange={(event) =>
                                        setSelectedStatusId(
                                          Number(event.target.value),
                                        )
                                      }
                                      disabled={
                                        statusOptionsLoading ||
                                        !statusOptions?.length
                                      }
                                    >
                                      {statusOptions?.map((status) => (
                                        <option
                                          key={status.id}
                                          value={status.id}
                                        >
                                          {status.name}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  <label className="editor-field">
                                    <span>
                                      Public note <b>Optional</b>
                                    </span>
                                    <textarea
                                      value={note}
                                      onChange={(event) =>
                                        setNote(event.target.value)
                                      }
                                      placeholder="Optional public note..."
                                      rows={4}
                                    />
                                  </label>
                                  <p className="workflow-hint">
                                    Redmine will check whether the status
                                    transition is allowed by the task workflow.
                                  </p>
                                  {statusOptionsLoading && (
                                    <div className="editor-feedback">
                                      Loading statuses...
                                    </div>
                                  )}
                                  {statusOptionsError && (
                                    <div
                                      className="editor-feedback error"
                                      role="alert"
                                    >
                                      {statusOptionsError}
                                    </div>
                                  )}
                                  {saveError && (
                                    <div
                                      className="editor-feedback error"
                                      role="alert"
                                    >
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
                                      savingIssueId === issue.id ||
                                      !statusOptions?.length
                                    }
                                  >
                                    {savingIssueId === issue.id
                                      ? "Saving..."
                                      : "Save to Redmine"}
                                  </button>
                                </form>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
              {(loading || refreshing) && issues.length > 0 && (
                <div className="table-loading-overlay" role="status">
                  <span className="table-spinner" />
                  <span>
                    {refreshing ? "Refreshing tasks..." : "Loading tasks..."}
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
                    {[25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="pagination-button"
                  type="button"
                  disabled={page === 1 || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span className="page-number">Page {page}</span>
                <button
                  className="pagination-button"
                  type="button"
                  disabled={!hasMore || loading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </button>
              </div>
              <span className="redmine-source">
                <span
                  className={`source-dot ${redmineBaseUrl ? "connected" : "pending"}`}
                />
                {redmineBaseUrl
                  ? `Showing ${issues.length} tasks`
                  : "Waiting for Redmine"}
              </span>
            </div>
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
