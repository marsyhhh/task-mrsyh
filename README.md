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

**New Task** includes `New`, `In Progress`, and `Pending` issues assigned to Marsyah; Follow Up By alone does not qualify for this tab. The other tabs combine issues assigned to Marsyah with issues whose `Follow Up By` field matches Marsyah. **Ready to Test** and **Deploy** use their corresponding statuses. **Not Completed** includes every owned task whose status is not marked closed by Redmine (falling back to the name `Closed` when Redmine omits that flag); **Completed** includes closed statuses, and **All** includes every owned task. Counts become complete when the snapshot finishes. The table defaults to 25 rows per page and supports 50 or 100. When editing a task currently in `Deployed`, the status dropdown is limited to `Feedback`, `Deployed`, `Closed`, and `Test-Failed`; other tasks show all Redmine statuses. Status updates can be saved without a note; a non-empty note is sent to Redmine as a public note.

The separate paginated `GET /api/issues` endpoint remains available for compatibility and includes a `Server-Timing: issue-list` duration; the dashboard uses the snapshot endpoint instead.

Daily summary cards count issues created today in the `Asia/Jakarta` time zone across all statuses, but only when Marsyah is the assignee; Follow Up By-only issues are excluded. The summary is independent of the selected tab and table page and is shown after the full snapshot loads.

The weekly line chart below **My tasks** uses `created_on` to count tasks currently assigned to Marsyah for each weekday (Monday–Friday, `Asia/Jakarta`). Its week selector defaults to the current week and includes earlier weeks represented in the loaded snapshot. It counts current assignees, not the historical date on which a task was assigned, and is calculated locally without additional Redmine issue-list requests.

When at least one browser tab is connected to `/api/events`, the server polls Redmine every 60 seconds and sends detected issue changes to open tabs through Server-Sent Events. This is near-real-time after detection, not an instant Redmine event feed; changes may take up to about 60 seconds to be detected. Polling stops when no tabs are connected. Notifications are only shown while the portal is open and the browser has granted permission. The portal attempts to request permission on startup and provides a one-time button if the browser requires a user gesture. Notifications while the portal is closed are not supported.

This project currently uses polling; it does not receive Redmine webhooks. Redmine's core REST API documentation describes pull-based issue endpoints, so outgoing webhook support depends on the Redmine instance or an installed plugin. The live subscriber and poll cursor are held in process memory; on Vercel, separate function instances do not share that state, and streamed responses can end at the function's maximum duration. Reliable push across instances requires a supported Redmine event source and an approved shared event-delivery mechanism, neither of which is configured by this repository.

The Redmine API key is used only on the server. Never add a `NEXT_PUBLIC_` prefix or send the key to the browser.

## Access limitations

This version does not include application-level sign-in. If deployed, restrict access using the hosting/access-control protections configured for the deployment. The Redmine API key remains server-side and must not be exposed to the browser.
