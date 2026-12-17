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

On dashboard load, `GET /api/issues/snapshot` streams all issues assigned to the current API user or matching Marsyah in the `Follow Up By` custom field (ID `11`), across all statuses. Redmine pages are sent to the browser in batches, deduplicated by issue ID, and displayed progressively. Tabs, counts, and daily summary are then derived from this snapshot, so changing tabs or table pages does not make another issue-list request to Redmine. A full initial load or manual refresh still retrieves the complete matching issue set; very large sets remain subject to Redmine and hosting execution limits.

**New Task** includes `New`, `In Progress`, and `Pending` issues assigned to Marsyah; Follow Up By alone does not qualify for this tab. The other tabs combine issues assigned to Marsyah with issues whose `Follow Up By` field matches Marsyah. **Ready to Test** and **Deploy** use their corresponding statuses. **Not Completed** includes every owned task whose status is not marked closed by Redmine (falling back to the name `Closed` when Redmine omits that flag); **Completed** includes closed statuses, and **All** includes every owned task. Counts become complete when the snapshot finishes. The table defaults to 5 rows per page and supports 10, 25, 50, or 100. When editing a task currently in `Deployed`, the status dropdown is limited to `Feedback`, `Deployed`, `Closed`, and `Test-Failed`; other tasks show all Redmine statuses. Status updates can be saved without a note; a non-empty note is sent to Redmine as a public note.

The search field beside **My tasks** filters only the selected tab's local snapshot by issue ID, subject, project, tracker, status, and priority (case-insensitive). It does not search descriptions or make extra Redmine requests. Search filters are applied before pagination, and changing the query returns to the first page.

On small screens, the task table remains a horizontally scrollable table and the expanded task details and editor use a single-column layout. **Start Date** is the issue creation date (`created_on`) and appears immediately before **Due Date**. Status, priority, start date, due date, and updated time can each be sorted ascending or descending; clicking the active header a third time clears sorting and restores the default Updated-descending order. Missing dates remain last.

Clicking the **Details** control beside a task title opens a modal headed by the task ID and subject, with project/tracker, description, and the existing update form. The modal is centered on desktop and nearly full-screen on mobile; close it with the close button, Escape, or backdrop click. Opening details fetches the full Redmine issue on demand so the editor can use custom-field metadata that may be absent from the task-list snapshot. The editor allows `Poin Support` as a non-negative number (use a dot for decimals) and `Estimated Completion Time` as `15 menit`, `30 menit`, `45 menit`, or `1 jam`; both inputs are optional. This English UI label maps to Redmine's `Estimasi Waktu Pengerjaan` custom field (with or without a trailing colon), so its Redmine configuration and stored values are unchanged. If Redmine still omits a field from the issue, the editor explains that the field must be enabled for the issue's tracker or project and leaves that input disabled. Redmine validation errors are shown in the editor. After a successful save, the modal closes; if saving fails, it stays open so the user can correct or retry.

The separate paginated `GET /api/issues` endpoint remains available for compatibility and includes a `Server-Timing: issue-list` duration; the dashboard uses the snapshot endpoint instead.

Daily summary cards count issues created today in the `Asia/Jakarta` time zone across all statuses, but only when Marsyah is the assignee; Follow Up By-only issues are excluded. The summary is independent of the selected tab and table page and is shown after the full snapshot loads.

The weekly line chart below **My tasks** uses `created_on` to count tasks currently assigned to Marsyah for each weekday (Monday–Friday, `Asia/Jakarta`). Its week selector defaults to the current week and includes earlier weeks represented in the loaded snapshot. It counts current assignees, not the historical date on which a task was assigned, and is calculated locally without additional Redmine issue-list requests.

While the dashboard is open, the browser checks `GET /api/issues/updates` about once per minute for issues changed since the previous successful check. The Redmine `updated_on` cursor is sent as whole-second UTC ISO time with an overlap to avoid missing updates at a poll boundary. A failed or timed-out check is retried sooner and its safe error detail is shown; returning to the dashboard triggers an immediate check. This request-based polling does not depend on a long-lived Vercel function or shared in-memory state. Updates are near-real-time, not instant; browser and operating-system background throttling can delay checks when the dashboard tab is hidden.

Desktop notifications are sent when a task enters **New Task**, changes into **Ready to test**, or changes into **Deploy/Deployed**. Routine edits that leave the task in the same category do not generate another notification. Click **Enable desktop notifications** and allow the permission prompt; permission is never requested automatically on page load. Notifications require browser permission and the dashboard page to remain open; they are not supported after the browser/page is closed. The initial snapshot does not generate notifications for existing tasks. Browser/OS notification settings can also suppress alerts.

This project polls Redmine's REST API; it does not receive Redmine webhooks. Redmine's core REST API is pull-based, and no shared event-delivery service is configured. The Redmine API key remains server-side and is never sent to the browser.

The Redmine API key is used only on the server. Never add a `NEXT_PUBLIC_` prefix or send the key to the browser.

## Access limitations

This version does not include application-level sign-in. If deployed, restrict access using the hosting/access-control protections configured for the deployment. The Redmine API key remains server-side and must not be exposed to the browser.
