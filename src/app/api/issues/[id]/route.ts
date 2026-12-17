import { NextResponse } from "next/server";
import { isRecord } from "@/lib/redmine";
import {
  fetchRedmineIssue,
  getRedmineContext,
  issueBelongsToTarget,
  redmineEndpoint,
  redmineHttpError,
  requestRedmine,
  REDMINE_WRITE_TIMEOUT_MS,
} from "@/lib/redmine-server";

const SUPPORT_POINTS_FIELD_NAME = "Poin Support";
const ESTIMATED_COMPLETION_FIELD_NAME = "Estimasi Waktu Pengerjaan:";
const ESTIMATED_COMPLETION_OPTIONS = [
  "15 menit",
  "30 menit",
  "45 menit",
  "1 jam",
];

function normalizeCustomFieldName(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/:\s*$/, "")
    .trim()
    .toLocaleLowerCase("en");
}

export async function GET(
  request: Request,
  context: RouteContext<"/api/issues/[id]">,
) {
  const { id } = await context.params;
  if (!/^[1-9]\d*$/.test(id)) {
    return NextResponse.json(
      { error: "Issue ID is invalid." },
      { status: 400 },
    );
  }

  const issueId = Number(id);
  if (!Number.isSafeInteger(issueId)) {
    return NextResponse.json(
      { error: "Issue ID is invalid." },
      { status: 400 },
    );
  }

  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const redmineContext = contextResult.value;
  const issueResult = await fetchRedmineIssue(
    redmineContext,
    issueId,
    request.signal,
  );
  if ("error" in issueResult) return issueResult.error;
  if (!issueBelongsToTarget(issueResult.value, redmineContext.currentUserId)) {
    return NextResponse.json(
      {
        error:
          "This issue is not assigned to Marsyah or listed under Follow Up By.",
      },
      { status: 404 },
    );
  }

  return NextResponse.json(
    { issue: issueResult.value },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

export async function PATCH(
  request: Request,
  context: RouteContext<"/api/issues/[id]">,
) {
  const { id } = await context.params;
  if (!/^[1-9]\d*$/.test(id)) {
    return NextResponse.json(
      { error: "Issue ID is invalid." },
      { status: 400 },
    );
  }

  const issueId = Number(id);
  if (!Number.isSafeInteger(issueId)) {
    return NextResponse.json(
      { error: "Issue ID is invalid." },
      { status: 400 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (
    !isRecord(payload) ||
    typeof payload.statusId !== "number" ||
    !Number.isSafeInteger(payload.statusId) ||
    payload.statusId <= 0 ||
    (payload.note !== undefined && typeof payload.note !== "string") ||
    (payload.supportPoints !== undefined &&
      typeof payload.supportPoints !== "string") ||
    (payload.estimatedCompletionTime !== undefined &&
      typeof payload.estimatedCompletionTime !== "string")
  ) {
    return NextResponse.json(
      {
        error:
          "Choose a valid status. If provided, the note and custom field values must be text.",
      },
      { status: 400 },
    );
  }

  if (
    typeof payload.supportPoints === "string" &&
    payload.supportPoints !== "" &&
    (!/^\d+(?:\.\d+)?$/.test(payload.supportPoints) ||
      !Number.isFinite(Number(payload.supportPoints)))
  ) {
    return NextResponse.json(
      { error: "Poin Support must be a non-negative number using a dot for decimals." },
      { status: 400 },
    );
  }
  if (
    typeof payload.estimatedCompletionTime === "string" &&
    payload.estimatedCompletionTime !== "" &&
    !ESTIMATED_COMPLETION_OPTIONS.includes(payload.estimatedCompletionTime)
  ) {
    return NextResponse.json(
      { error: "Choose a valid estimated completion time." },
      { status: 400 },
    );
  }

  const contextResult = await getRedmineContext(request.signal);
  if ("error" in contextResult) return contextResult.error;

  const redmineContext = contextResult.value;
  const issueResult = await fetchRedmineIssue(
    redmineContext,
    issueId,
    request.signal,
  );
  if ("error" in issueResult) return issueResult.error;
  if (!issueBelongsToTarget(issueResult.value, redmineContext.currentUserId)) {
    return NextResponse.json(
      { error: "This issue is not assigned to Marsyah or listed under Follow Up By." },
      { status: 404 },
    );
  }

  const update: {
    status_id: number;
    notes?: string;
    custom_fields?: { id: number; value: string }[];
  } = {
    status_id: payload.statusId,
  };
  if (typeof payload.note === "string" && payload.note.trim()) {
    update.notes = payload.note.trim();
  }
  const customFieldValues = [
    ...(typeof payload.supportPoints === "string"
      ? [{ name: SUPPORT_POINTS_FIELD_NAME, value: payload.supportPoints }]
      : []),
    ...(typeof payload.estimatedCompletionTime === "string"
      ? [
          {
            name: ESTIMATED_COMPLETION_FIELD_NAME,
            value: payload.estimatedCompletionTime,
          },
        ]
      : []),
  ];
  if (customFieldValues.length > 0) {
    const resolvedCustomFields: { id: number; value: string }[] = [];
    for (const { name, value } of customFieldValues) {
      const matchingFields =
        issueResult.value.custom_fields?.filter(
          (field) =>
            normalizeCustomFieldName(field.name) ===
            normalizeCustomFieldName(name),
        ) ?? [];
      if (matchingFields.length !== 1) {
        return NextResponse.json(
          {
            error:
              matchingFields.length === 0
                ? `Redmine did not return the "${name}" field for this task.`
                : `The "${name}" field is ambiguous on this task.`,
          },
          { status: 422 },
        );
      }
      resolvedCustomFields.push({
        id: matchingFields[0].id,
        value,
      });
    }
    update.custom_fields = resolvedCustomFields;
  }

  const result = await requestRedmine(
    redmineEndpoint(redmineContext.baseUrl, `issues/${issueId}.json`),
    redmineContext.apiKey,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        issue: update,
      }),
    },
    REDMINE_WRITE_TIMEOUT_MS,
    request.signal,
  );
  if ("error" in result) return result.error;
  if (!result.value.ok) {
    return redmineHttpError(result.value, redmineContext.apiKey);
  }

  return NextResponse.json(
    { updated: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
