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
