import { NextResponse } from "next/server";
import {
  isRecord,
  isValidEstimatedCompletionTime,
  isValidSupportPoints,
  REDMINE_TEAM_GROUP_ID,
  REDMINE_TEAM_GROUP_NAME,
  type RedmineIssue,
} from "@/lib/redmine";
import {
  fetchRedmineIssue,
  fetchRedmineUserName,
  getRedmineContext,
  issueBelongsToDashboard,
  redmineEndpoint,
  redmineHttpError,
  requestRedmine,
  REDMINE_WRITE_TIMEOUT_MS,
  withTeamAssigneeName,
} from "@/lib/redmine-server";

const SUPPORT_POINTS_FIELD_NAME = "Poin Support";
const ESTIMATED_COMPLETION_FIELD_NAME = "Estimasi Waktu Pengerjaan:";

function normalizeCustomFieldName(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/:\s*$/, "")
    .trim()
    .toLocaleLowerCase("en");
}

function getJournalAssigneeIds(issue: RedmineIssue) {
  const ids = new Set<number>();
  for (const journal of issue.journals ?? []) {
    for (const detail of journal.details ?? []) {
      if (detail.name !== "assigned_to_id") continue;
      for (const value of [detail.old_value, detail.new_value]) {
        const id =
          typeof value === "number"
            ? value
            : typeof value === "string" && /^[1-9]\d*$/.test(value)
              ? Number(value)
              : NaN;
        if (Number.isSafeInteger(id) && id > 0) ids.add(id);
      }
    }
  }
  return Array.from(ids);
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
    ["attachments", "relations", "journals"],
  );
  if ("error" in issueResult) return issueResult.error;
  if (
    !issueBelongsToDashboard(
      issueResult.value,
      redmineContext.currentUserId,
      REDMINE_TEAM_GROUP_ID,
    )
  ) {
    return NextResponse.json(
      {
        error: "This issue is not assigned to Marsyah or Team PDL Retribusi, and is not listed under Follow Up By.",
      },
      { status: 404 },
    );
  }

  const assigneeIds = getJournalAssigneeIds(issueResult.value);
  const groupNames = new Map(
    redmineContext.currentUserGroups.map(({ id: groupId, name }) => [
      groupId,
      name,
    ]),
  );
  groupNames.set(REDMINE_TEAM_GROUP_ID, REDMINE_TEAM_GROUP_NAME);
  const userIds = assigneeIds.filter(
    (assigneeId) => !groupNames.has(assigneeId),
  );
  const userNameResults = await Promise.all(
    userIds.map((userId) =>
      fetchRedmineUserName(redmineContext, userId, request.signal),
    ),
  );
  const failedUserResult = userNameResults.find(
    (result): result is { error: NextResponse } => "error" in result,
  );
  if (failedUserResult) return failedUserResult.error;

  const userNames: Record<string, string> = {};
  userIds.forEach((userId, index) => {
    const result = userNameResults[index];
    if ("error" in result) return;
    if (result.value) userNames[String(userId)] = result.value;
  });

  const journalAssigneeNames: Record<string, string> = {};
  for (const assigneeId of assigneeIds) {
    journalAssigneeNames[String(assigneeId)] =
      groupNames.get(assigneeId) ??
      userNames[String(assigneeId)] ??
      `Assignee #${assigneeId}`;
  }

  return NextResponse.json(
    {
      issue: withTeamAssigneeName(issueResult.value),
      journalAssigneeNames,
    },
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
    !isValidSupportPoints(payload.supportPoints)
  ) {
    return NextResponse.json(
      { error: "Poin Support must be a non-negative number using a dot for decimals." },
      { status: 400 },
    );
  }
  if (
    typeof payload.estimatedCompletionTime === "string" &&
    !isValidEstimatedCompletionTime(payload.estimatedCompletionTime)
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
  if (
    !issueBelongsToDashboard(
      issueResult.value,
      redmineContext.currentUserId,
      REDMINE_TEAM_GROUP_ID,
    )
  ) {
    return NextResponse.json(
      {
        error:
          "This issue is not assigned to Marsyah or Team PDL Retribusi, and is not listed under Follow Up By.",
      },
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
