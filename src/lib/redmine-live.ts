import "server-only";

import {
  fetchOwnedIssues,
  getRedmineContext,
  REDMINE_FOLLOW_UP_FIELD_ID,
  REDMINE_TARGET_USER_NAME,
} from "@/lib/redmine-server";
import type { RedmineIssue } from "@/lib/redmine";

const REDMINE_LIVE_POLL_INTERVAL_MS = 60_000;
const REDMINE_CURSOR_OVERLAP_MS = 1_000;
const MAX_TRACKED_ISSUES = 10_000;

export type RedmineLiveEvent =
  | { type: "connected"; checkedAt: string }
  | { type: "issues"; issues: RedmineIssue[]; redmineBaseUrl: string }
  | { type: "issue-error"; message: string };

type Listener = (event: RedmineLiveEvent) => void;

interface LiveState {
  listeners: Set<Listener>;
  seenVersions: Map<number, string>;
  cursor: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  controller: AbortController | null;
}

const globalForRedmine = globalThis as typeof globalThis & {
  redmineLiveIssueState?: LiveState;
};

const liveState =
  globalForRedmine.redmineLiveIssueState ??
  (globalForRedmine.redmineLiveIssueState = {
    listeners: new Set(),
    seenVersions: new Map(),
    cursor: null,
    timer: null,
    controller: null,
  });

function publish(event: RedmineLiveEvent) {
  for (const listener of liveState.listeners) listener(event);
}

function getErrorMessage(result: { error: Response }) {
  return result.error.status === 504
    ? "Redmine live updates timed out. The server will retry."
    : "Unable to check Redmine for live updates. The server will retry.";
}

async function pollRedmineForChanges() {
  if (liveState.listeners.size === 0 || liveState.controller) return;

  const controller = new AbortController();
  liveState.controller = controller;
  const pollStartedAt = Date.now();
  const cursor =
    liveState.cursor ??
    new Date(pollStartedAt - REDMINE_CURSOR_OVERLAP_MS).toISOString();

  try {
    const contextResult = await getRedmineContext(controller.signal);
    if ("error" in contextResult) {
      if (!controller.signal.aborted) {
        publish({
          type: "issue-error",
          message: getErrorMessage(contextResult),
        });
      }
      return;
    }

    const context = contextResult.value;
    const issuesResult = await fetchOwnedIssues(
      context,
      [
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
      ],
      controller.signal,
    );
    if ("error" in issuesResult) {
      if (!controller.signal.aborted) {
        publish({
          type: "issue-error",
          message: getErrorMessage(issuesResult),
        });
      }
      return;
    }

    const changedIssues = issuesResult.value.filter((issue) => {
      const previousVersion = liveState.seenVersions.get(issue.id);
      liveState.seenVersions.set(issue.id, issue.updated_on);
      return previousVersion !== issue.updated_on;
    });
    if (liveState.seenVersions.size > MAX_TRACKED_ISSUES) {
      const oldestIds = Array.from(liveState.seenVersions.keys()).slice(
        0,
        liveState.seenVersions.size - MAX_TRACKED_ISSUES,
      );
      for (const id of oldestIds) liveState.seenVersions.delete(id);
    }

    liveState.cursor = new Date(pollStartedAt).toISOString();
    if (changedIssues.length > 0) {
      const base = context.baseUrl.toString();
      const redmineBaseUrl = base.endsWith("/") ? base : `${base}/`;
      publish({
        type: "issues",
        issues: changedIssues,
        redmineBaseUrl,
      });
    }
  } catch {
    if (!controller.signal.aborted) {
      publish({
        type: "issue-error",
        message: "Unable to check Redmine for live updates. The server will retry.",
      });
    }
  } finally {
    if (liveState.controller === controller) liveState.controller = null;
    if (liveState.listeners.size > 0 && !controller.signal.aborted) {
      liveState.timer = setTimeout(
        () => void pollRedmineForChanges(),
        REDMINE_LIVE_POLL_INTERVAL_MS,
      );
    }
  }
}

export function subscribeToRedmineLiveUpdates(listener: Listener) {
  liveState.listeners.add(listener);

  if (liveState.listeners.size === 1) {
    liveState.cursor = new Date().toISOString();
    liveState.seenVersions.clear();
    liveState.timer = setTimeout(() => void pollRedmineForChanges(), 0);
  }

  listener({ type: "connected", checkedAt: new Date().toISOString() });

  let subscribed = true;
  return () => {
    if (!subscribed) return;
    subscribed = false;
    liveState.listeners.delete(listener);

    if (liveState.listeners.size === 0) {
      if (liveState.timer) clearTimeout(liveState.timer);
      liveState.timer = null;
      liveState.controller?.abort();
      liveState.controller = null;
      liveState.cursor = null;
      liveState.seenVersions.clear();
    }
  };
}

export function redmineLiveSubscriberCount() {
  return liveState.listeners.size;
}

