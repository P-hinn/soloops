# soloops 0.4.0

## What's new

- Describe an outcome in the agent hub at `/agents`. A model plans up to five tickets, picks an available model for each and explains its choice. The worker runs them in order and continues when you close the browser.
- Choose per goal which project sources the planner may use: open tasks, pipeline status of connected repositories or active n8n workflows. Review and edit the context before you start.
- The hub now reads from top to bottom. **Gerade aktiv** counts what runs, what waits for you and what is blocked, and lists every open model call with its model, phase and duration. Select a counter to see the goals behind it.
- Each goal is one card with a sentence on its state and whose turn it is. The goal that needs attention opens by itself and shows every step.
- **Ergebnisse** names the place of every outcome. Text stays in soloops, where you can open, copy or download it. Tickets live on the project board. Code arrives as a branch or pull request in the repository, and the list links the Claude Code session.
- The macOS app shows agents that work outside soloops: threads in T3 Code and Claude Code sessions with their status, open chat apps and, after you opt in, chat tabs in Chrome and Safari. The scan reads titles and status only, stores nothing and sends nothing on.
- Under **Einstellungen → KI-Verbindungen**, open the provider console, store one API key per provider and pick the model from a list. Stored keys stay masked.
- Each text step records its output budget. After an output-limit failure a manual retry can raise the budget for that step.
- The calendar's time grid can be scrolled with the keyboard, including in an empty week.

## Updating to 0.4.0

Update the repository, then run `docker compose up -d --build` with the existing configuration and keep your `JWT_SECRET`. The migration service adds goal links, ticket sources and the output budget to the agent tables. Install the new macOS app to see agents on this Mac. The disk image alone does not update the web interface or worker. macOS asks for permission the first time soloops reads browser tabs.

# soloops 0.3.0

## What's new

- Collapse the sidebar to icons or use the menu on narrow screens. Search pages and records with Command+K or Ctrl+K, then use the arrow keys and Enter.
- Open an event or task from the dashboard. Quick actions now open the creation form directly. Filter invoices by customer, project, number and status, or find a settings section by keyword.
- The dashboard highlights today's calendar, all open tasks and due follow-ups. Its overview refreshes every minute while visible.
- Press Command+Shift+E or Ctrl+Shift+E anywhere in the signed-in interface to capture a task or note without an AI key.
- Under Invoices, schedule a fixed net amount per client monthly, quarterly or yearly. Pause, resume or delete a series without changing existing invoices.
- The worker checks every 15 minutes. It creates one editable draft per due series per run, including missed dates after a pause. It never sends drafts. Short months use the last valid day and retain the original day for subsequent months.
- Settings now opens the existing native backup and restore window on macOS. Automatic backups remain opt-in and require the desktop app to be running.
- Returning users see the release log once per version and browser profile. Replay the five-step update tour from Settings. New installations retain the welcome tour.

## Updating to 0.3.0

Update the repository, then run `docker compose up -d --build` with the existing configuration. The migration service adds the InvoicePlan table and regenerates Prisma. Update the macOS app for the backup shortcut. The disk image alone does not update the web interface or worker.

# soloops 0.2.0

## Time tracking and invoicing

- Jump to today, the current week, the current month or the previous month in the time view. Weeks start on Monday.
- Date filters and invoice drafts use whole days in the configured time zone. The previous month includes its final day, even across a leap year or clock change.
- Time reports use the rates recorded on each booking. The entry count and unbilled hours cover the entire period, including entries beyond the list limit.
- Grouped invoices keep separate line items for each hourly rate within a project. Concurrent drafts cannot claim the same entries twice.
- Invalid ranges and failed requests show an error. A late response cannot overwrite a newer date selection.
- Project deadlines can be removed with one click, including in WebKit.
- Offer dates and follow-up shortcuts use the local calendar day.

## Updating

Update the repository and run `docker compose up -d --build` from the project directory.
The Apple Silicon disk image updates the desktop shell. The web interface and API run in Docker.
No new migration is required for these changes. Existing invoices remain unchanged.
