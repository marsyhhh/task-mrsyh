# Mutiara Desk

A personal Redmine task dashboard with an English interface. Redmine remains the source of truth for task data and updates.

## Run locally

Requires Node.js 20 or later. Copy `.env.example` to `.env.local` and add your Redmine URL and account API key:

```powershell
Copy-Item .env.example .env.local
```

```dotenv
REDMINE_URL=https://redmine.company.example/
REDMINE_API_KEY=your_redmine_account_api_key
```

Start the development server:

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Development and production servers bind to `127.0.0.1`; this version is intended for local use only.

## Redmine integration

On dashboard load, `GET /api/issues/snapshot` streams all issues assigned to the current API user, assigned to the Redmine group **Team PDL Retribusi**, or matching Marsyah in the `Follow Up By` custom field (ID `11`), across all statuses. Redmine pages are sent to the browser in batches, deduplicated by issue ID, and displayed progressively. Tabs, counts, and daily summary are then derived from this snapshot, so changing tabs or table pages does not make another issue-list request to Redmine. A full initial load or manual refresh still retrieves the complete matching issue set; very large sets remain subject to Redmine and hosting execution limits.

The tracker tabs include tasks assigned to Marsyah or listing Marsyah in `Follow Up By`. **Support** has separate `New`, `In Progress`, `Pending`, and Redmine-closed sections; Support tasks with other statuses remain available in **All**. **Enhancement** and **Bug Fix** each have `Ready to test`, `Testing`, `Deployed`, and `All` sections, in that order. The `Deployed` section matches the Redmine status named `Deployed`; each `All` section contains every task in that tracker, including tasks already shown in the named status sections. **Team** is a flat list of all statuses and trackers assigned to Redmine assignee ID `248`, displayed as `Team PDL Retribusi`; its badge counts unique tasks with that assignee ID. Team task details are read-only in the UI and do not show status update actions. **All** is one list of every personal task, regardless of tracker; Team tasks are not added to All unless they also match the existing personal ownership filters. All five dashboard tabs remain visible, including when a category has no tasks. Search applies to the active tab. Each main tab has one sortable table header; in category tabs, its sort is applied within every status section without repeating sortable headers. Each main tab has one shared pagination control across its sections. The table defaults to 10 rows per page and supports 5, 25, 50, or 100; short pages show empty row slots to preserve the selected table height. Support badges count `New`, `In Progress`, and `Pending` (not `Closed`); Enhancement and Bug Fix badges count `Ready to test`, `Testing`, and `Deployed` (not `All`). Category badges can show 0, and the **All** badge remains the total number of personal tasks. Tab and section counts update from the loaded snapshot. Task detail offers direct status actions for `New` → `In Progress`, `In Progress` → `Closed`, `Ready to test` → `Testing`, `Testing` → `Test-Passed` or `Test-Failed`, and `Deployed` → `Closed`. Other statuses have no status action. Redmine still validates whether each transition is allowed by its workflow.

The search field beside **My tasks** filters only the selected tab's local snapshot by issue ID, subject, project, tracker, status, and priority (case-insensitive). It does not search descriptions or make extra Redmine requests. Search filters are applied before pagination, and changing the query returns to the first page.

On small screens, the task table remains a horizontally scrollable table and the expanded task details and editor use a single-column layout. **Start Date** is the issue creation date (`created_on`) and appears immediately before **Due Date**. Status, priority, start date, due date, and updated time can each be sorted ascending or descending; clicking the active header a third time clears sorting and restores the default Updated-descending order. Missing dates remain last.

Clicking a task title opens a modal headed by the task ID and subject, with project/tracker, description, attached files, related issues, and status history. Direct status action buttons replace the update form; successful status changes are sent to Redmine, while Redmine workflow errors remain visible in the modal. The modal is centered on desktop and nearly full-screen on mobile; close it with the close button, Escape, or backdrop click. Opening details fetches attachments, relations, and journal history on demand. Journal assignee IDs are matched to the current Redmine user's groups before user lookup so group assignees are shown by name; ID `248` is explicitly displayed as `Team PDL Retribusi`.

The separate paginated `GET /api/issues` endpoint remains available for compatibility and includes a `Server-Timing: issue-list` duration; the dashboard uses the snapshot endpoint instead.

The daily grouped bar chart below **My tasks** uses `created_on` (`Asia/Jakarta`) to show separate counts for tasks currently assigned to Marsyah and tasks listing Marsyah in the `Follow Up By` custom field (ID `11`), with both bars displayed side by side for each date. A task matching both is counted in both series. The calendar date range defaults to the full current month and can be changed to any inclusive range of 7–31 days; the chart shows every date in the selected range, including dates with zero tasks. Counts use the loaded snapshot and do not make additional Redmine issue-list requests.

While the dashboard is open, the browser checks `GET /api/issues/updates` about once per minute for issues changed since the previous successful check. The Redmine `updated_on` cursor is sent as whole-second UTC ISO time with an overlap to avoid missing updates at a poll boundary. A failed or timed-out check is retried sooner and its safe error detail is shown; returning to the dashboard triggers an immediate check. This request-based polling does not depend on a long-lived Vercel function or shared in-memory state. Updates are near-real-time, not instant; browser and operating-system background throttling can delay checks when the dashboard tab is hidden.

Desktop notifications are sent when a task enters **New Task**, changes into **Ready to test**, or changes into **Deploy/Deployed**. Routine edits that leave the task in the same category do not generate another notification. When notifications are inactive, a banner appears above the dashboard with the relevant status and, when permission has not been decided, an **Enable desktop notifications** button. The banner disappears when permission is granted; permission is never requested automatically on page load. Notifications require browser permission and the dashboard page to remain open; they are not supported after the browser/page is closed. The initial snapshot does not generate notifications for existing tasks. Browser/OS notification settings can also suppress alerts.

This project polls Redmine's REST API; it does not receive Redmine webhooks. Redmine's core REST API is pull-based, and no shared event-delivery service is configured. The Redmine API key remains server-side and is never sent to the browser.

The Redmine API key is used only on the server. Never add a `NEXT_PUBLIC_` prefix or send the key to the browser.

## Access limitations

This version does not include application-level sign-in. If deployed, restrict access using the hosting/access-control protections configured for the deployment. The Redmine API key remains server-side and must not be exposed to the browser.
