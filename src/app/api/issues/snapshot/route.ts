import {
  fetchOwnedIssues,
  fetchRedmineIssueStatuses,
  getRedmineContext,
  issueBelongsToTarget,
  REDMINE_FOLLOW_UP_FIELD_ID,
  REDMINE_TARGET_USER_NAME,
} from "@/lib/redmine-server";
import { isRecord } from "@/lib/redmine";

export const maxDuration = 300;

export async function GET(request: Request) {
  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const context = contextResult.value;
  const statusesResult = await fetchRedmineIssueStatuses(
    context,
    request.signal,
  );
  if ("error" in statusesResult) return statusesResult.error;

  const base = context.baseUrl.toString();
  const redmineBaseUrl = base.endsWith("/") ? base : `${base}/`;
  const filters: Record<string, string>[] = [
    {
      assigned_to_id: String(context.currentUserId),
      status_id: "*",
    },
    {
      [`cf_${REDMINE_FOLLOW_UP_FIELD_ID}`]: REDMINE_TARGET_USER_NAME,
      status_id: "*",
    },
  ];
  const encoder = new TextEncoder();
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  let cancelled = false;
  if (request.signal.aborted) {
    abort();
  } else {
    request.signal.addEventListener("abort", abort, { once: true });
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (payload: unknown) => {
        if (cancelled || abortController.signal.aborted) return;
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      };

      send({
        type: "start",
        redmineBaseUrl,
        statuses: statusesResult.value,
      });

      void fetchOwnedIssues(
        context,
        filters,
        abortController.signal,
        (filterIndex, page, loadedCount) => {
          send({
            type: "batch",
            filterIndex,
            issues: page.issues.filter((issue) =>
              issueBelongsToTarget(issue, context.currentUserId),
            ),
            loadedCount,
            totalCount: page.totalCount,
          });
        },
      )
        .then(async (result) => {
          if ("error" in result) {
            const payload: unknown = await result.error.json();
            const message =
              isRecord(payload) && typeof payload.error === "string"
                ? payload.error
                : `Redmine returned HTTP ${result.error.status}.`;
            send({ type: "error", message });
            return;
          }

          send({ type: "complete", issueCount: result.value.length });
        })
        .catch((error: unknown) => {
          send({
            type: "error",
            message:
              error instanceof Error
                ? error.message
                : "An unexpected error occurred while loading tasks.",
          });
        })
        .finally(() => {
          request.signal.removeEventListener("abort", abort);
          if (!cancelled) controller.close();
        });
    },
    cancel() {
      cancelled = true;
      abortController.abort();
      request.signal.removeEventListener("abort", abort);
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-store, no-transform",
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
