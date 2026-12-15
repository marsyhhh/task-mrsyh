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

The server-side `GET /api/issues` route reads the current API user's ID and retrieves only the selected tab. **New Task** includes `New`, `In Progress`, and `Pending` issues assigned to Marsyah; Follow Up By alone does not qualify for this tab. The other tabs combine issues assigned to Marsyah with issues whose `Follow Up By` custom field (ID `11`) matches Marsyah. Results are deduplicated. **Ready to Test**, **Deploy** (`Deployed` in Redmine), **Completed** (`Closed`), and **All** use their respective status filters.

Each tab shows the total number of distinct matching issues across all pages. The count endpoint uses Redmine's `total_count` for the owner filters and subtracts issues matching both owner filters, so counting does not download every issue. Successful tab counts are cached in server memory for 60 seconds and refreshed after live issue updates or a manual refresh. The table defaults to 25 rows per page and supports 50 or 100. Status updates can be saved without a note; a non-empty note is sent to Redmine as a public note.

Daily summary cards count issues created today in the `Asia/Jakarta` time zone across all statuses, but only when Marsyah is the assignee; Follow Up By-only issues are excluded. The summary is independent of the selected tab and table page.

When at least one browser tab is connected to `/api/events`, the server polls Redmine every 60 seconds and sends detected issue changes to open tabs through Server-Sent Events. This is near-real-time after detection, not an instant Redmine event feed; changes may take up to about 60 seconds to be detected. Polling stops when no tabs are connected. Notifications are only shown while the portal is open and the browser has granted permission. The portal attempts to request permission on startup and provides a one-time button if the browser requires a user gesture. Notifications while the portal is closed are not supported.

The Redmine API key is used only on the server. Never add a `NEXT_PUBLIC_` prefix or send the key to the browser.

## Access limitations

This version does not include sign-in. Keep it local; do not change the bind address, expose the port to a network, or deploy it to a company or public server without company-approved authentication and security review.
