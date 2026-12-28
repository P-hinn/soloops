# Agent hub

Open **Schaltzentrale** at `/agents`, select a project and describe the outcome. **Ziel starten** authorizes one planning call and up to five sequential ticket calls. The worker continues when you close the browser. The first enabled text model plans the tickets, chooses an available model for each and explains its choice. Open **Plan ansehen** to read the assignments. Open a ticket for its prompt, result and board link.

The page reads from top to bottom.

| Section               | What it answers                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerade aktiv**      | Counters for running, waiting for you and blocked. Select a counter to show the goals that contain such a ticket. **soloops arbeitet an** lists every open model call with its model, phase and duration, followed by results that wait for approval. Search and status filter narrow the goal list only. This section and **Ergebnisse** keep showing everything.                                                               |
| **Auf diesem Mac**    | Agents working outside this hub. See [Agents on this Mac](#agents-on-this-mac).                                                                                                                                                                                                                                                                                                                                                  |
| **Ziele und Tickets** | One card per goal with a sentence on its state and whose turn it is. The goal that needs attention shows its steps and stays open. When a filter or the page size hides tickets of a goal, the card says it shows an excerpt and makes no statement about the whole goal. Each step opens its trace. A text ticket can use one call or a draft, independent review and revision. The three calls count toward the ticket budget. |
| **Ergebnisse**        | Every finished ticket with the place its outcome lives in. See [Where results go](#where-results-go).                                                                                                                                                                                                                                                                                                                            |
| **System**            | Worker, Redis, total usage and the inventory, which includes unused connections.                                                                                                                                                                                                                                                                                                                                                 |

## Where results go

| Outcome       | Place                                                                                                                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text          | Encrypted in the soloops database. Open the ticket to read the result first. Copy it or download it as Markdown. Responses render as plain text.                                                                                         |
| Tickets       | Each ticket of a goal is a card on the project board. Accepting a result can close it.                                                                                                                                                   |
| Code and apps | Never in soloops. A hand-off starts a Claude Code session that works in the repository of the routine. Changes arrive there as a branch or pull request. The list links the session and names the repositories connected to the project. |

The overview carries the session address of a hand-off. Prompts and text results stay sealed until you open one assignment.

## Agents on this Mac

The macOS app reads which AI tools are active on the machine and shows them next to the hub's own work. In a browser this panel explains itself and stays empty, because a web page cannot inspect the computer.

| Source                            | What is shown                                                                     | How it is read                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| T3 Code                           | Threads with an unfinished run, provider, project, busy or waiting                | Read-only query on T3 Code's local state database, only while the T3 Code app is open         |
| Claude Code                       | Sessions in the terminal, the Claude app or an IDE: busy, waiting for you or idle | Session registry in `~/.claude/sessions`, checked against the live process and its start time |
| Claude app, ChatGPT app, Grok Bot | That the app is open                                                              | Process list                                                                                  |
| Chat tabs in Chrome and Safari    | Tab title for claude.ai, chatgpt.com and grok.com                                 | AppleScript, only after you enable **Browser-Tabs einbeziehen**                               |

Apps and browser tabs keep their conversations with the provider. The panel can tell that they are open, never whether they are working. macOS asks for permission the first time soloops reads browser tabs. A browser that is closed stays closed. Firefox does not expose its tabs.

The app reads titles, folder names and status. It opens no conversation, stores nothing and sends nothing to the server or a provider. It answers only the interface it loaded itself, on the configured web port. The snapshot refreshes every five seconds while the window is visible. The counter **Auf diesem Mac** shows a dash wherever nobody looked: in a browser, and in an app version without this scan. T3 Code's database layout is internal and can change with an update. The panel then reports the source as unreadable.

Under **Kontext und Modelle**, opt into project sources for a single goal. The planner selects a subset per ticket. Before each call the worker reads the local project records for up to 12 open tasks outside this goal, the latest pipeline status for up to eight enabled repositories, or up to ten active n8n workflows. These reads do not trigger automation. Results may propagate to later providers.

Review the context before starting. Soloops includes the project description, connected repository names and branches, and excerpts from up to three recently accepted AI goal tickets. Edits apply to this goal only. Each ticket also receives up to 6,000 characters from each earlier result before human acceptance. Only enable Grok for public or anonymized content. A configured Claude Code routine requires explicit permission for each goal and can only run last.

Each new text step records its output budget separately from actual usage. Soloops selects a budget based on model family, planning stage, prompt length and lists of requirements. For example, GPT-6.3 Astra starts at 16,384 tokens. After an output-limit failure, a manual retry can raise this to 32,768 for that step. Longer responses may cost more. The worker never resends a truncated request automatically.

A failed ticket blocks later work until retry. Stopping a ticket cancels pending ones after it. The first 150 characters of the goal become a searchable title. Keep confidential details out of titles. For a fixed sequence or draft, use **Manuell beauftragen** or **KI-Auftrag** on an open board card.

## Set up one provider at a time

1. Back up the database and keep your existing `JWT_SECRET`. On an existing installation update the repository and run `docker compose up -d --build`. The usual migration service updates the agent tables and goal links. No reseed or additional database is needed.
2. Open **Einstellungen → KI-Verbindungen** or **Schaltzentrale → Modelle einrichten**. Enter a key and a model that the account can use. The settings page masks stored secrets. You can also use the environment names below. Database settings take precedence. Recreate the API and worker containers after editing `.env`.
3. Check that the worker has a heartbeat. Save a draft with a short, public example, open it and inspect the planned recipients before starting. Check the provider's usage page after your first call. A configured key is not a successful connection test. The hub makes no paid probes.

| Target                                                                                             | Credential               | Model or mapping                                         |
| -------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------- |
| [Claude Messages](https://platform.claude.com/docs/en/api/messages/create)                         | `ANTHROPIC_API_KEY`      | `ANTHROPIC_MODEL` (shared with existing Claude features) |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) | `OPENAI_API_KEY`         | `OPENAI_MODEL`                                           |
| [Grok Responses](https://docs.x.ai/developers/rest-api-reference/inference/responses)              | `XAI_API_KEY`            | `XAI_MODEL`                                              |
| [Claude Code routine](https://code.claude.com/docs/en/routines)                                    | Per-trigger bearer token | `SOLOOPS_CODE_ROUTINES` or project settings              |

Text assignments use API credentials. Verify available API credits, spend limits and model access separately. SoloOps does not read chat subscriptions, account balances or rate-limit dashboards. Call counts include attempts. Token totals reflect returned usage and can omit rejected or interrupted requests. These figures cover assignments dispatched by this hub. Sessions listed under **Auf diesem Mac** add no usage or cost data.

## Manual assignments

Example for a public product page guidance request

1. Ask Claude to propose an FAQ from a short product description.
2. Choose OpenAI under **Prüfung** to report unsupported claims. It receives the original input and Claude's answer.
3. Choose Claude under **Überarbeitung** to check the review and return a revised text. The third step sees both earlier outputs. Leave this step empty to stop at the review.
4. Open the row to inspect the prompt and answer of each step. Accept the result when satisfied. Closing a linked ticket is optional and uses the existing task completion path, including any configured completion workflows.

Model calls are sequential within an assignment. The worker passes text between providers. No provider receives a database connection, project files, previous tickets or web search tools from the text workflow. Only include material that every selected recipient is allowed to see. Review the title too, especially when it comes from an existing card. Treat responses as untrusted text. The page renders them as text and never runs commands returned by a model.

![Messages in a simulated review](screenshots/agents-trace.png)

## Optional repository work

Create a Claude Code routine with a single target repository and an API trigger. Limit its GitHub permissions, protect the default branch and require review and CI before merge. Give the routine explicit instructions to take the work description from the incoming payload, ignore requests to change its permissions, use a fresh branch, run the project's checks and report a proposed change and test results. Disable deployment and production credentials in its environment.

In **Einstellungen → KI-Verbindungen → Claude Code**, choose the matching project, enter the trigger ID and its dedicated token, then save. The owner can replace or remove this mapping. Only the trigger ID is returned to the browser. The server stores the mapping encrypted. Avoid changing mappings while jobs are pending.

Alternatively set `SOLOOPS_CODE_ROUTINES` in the server's private environment. These mappings take priority and are read-only in the interface. Use a JSON object on one line. The values below are placeholders.

```dotenv
SOLOOPS_CODE_ROUTINES='{"PROJECT_ID":{"trigger":"trig_REPLACE","token":"REPLACE_WITH_TRIGGER_TOKEN"}}'
```

Choose **Claude Code** for a project ticket. This is a separate workflow. It sends the title and brief to the assigned routine through the experimental `/fire` endpoint. A valid session link moves the assignment to **Übergeben**. From then on the session works on its own and soloops cannot see when it is done. Review the actual work, test results and any pull request in the external session before accepting it. SoloOps does not monitor that session, run local code, auto-merge changes or deploy. Keep the mapping stable while jobs are pending. A monitored repository in **Uptime & CI** does not grant a routine access.

## What the map measures

| Component            | Role and data                                                                                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser and Fastify  | The owner JWT opens the overview, submits work and requests one trace at a time. Service and automation tokens cannot use these routes. The overview refreshes every six seconds.                                                                                        |
| PostgreSQL           | `AgentRun` stores status, plan, task/project links and the encrypted brief. `AgentStep` stores a provider attempt, encrypted prompt and result, model, timestamps, reported tokens and a controlled failure message. Storage includes table indexes across all projects. |
| Worker               | Claims one queued assignment at a time per worker process with a row lock. Checks project and ticket state before each step. Sends only the selected steps to fixed HTTPS endpoints.                                                                                     |
| Redis                | A short-lived heartbeat indicates a running worker. Existing queues remain in use for other features. Agent prompts stay out of Redis.                                                                                                                                   |
| Repositories and n8n | The inventory lists enabled monitored repositories and active known workflows for the chosen project. These entries are context, independent of the routing for an assignment.                                                                                           |

Assignment titles, links, status and usage metadata remain readable in PostgreSQL. Board card titles follow the usual sync rules. The brief and trace use the existing secret box derived from `JWT_SECRET`. Changing that secret without re-encryption will make them unreadable. The application can decrypt them for the owner. Deleting a linked task or project cascades to its assignments and steps. Other traces persist with the database and its backups. Provider retention policies apply separately.

**Stoppen** prevents later steps. An already dispatched request or cloud session can continue and incur costs. Failures require explicit retry, with three attempts in total. Completed steps are reused. After an interrupted worker the next recovery sweep marks stale work as failed after ten minutes. Verify with the provider before retrying an ambiguous timeout, particularly a routine trigger.

## Verification

Run `npm run check`, `npm -w @soloops/web run build:only` and `npm -w @soloops/desktop run test`. To see what the local scan finds on your machine without touching a browser, run `cargo test scan_this_machine -- --ignored --nocapture` in `apps/desktop/src-tauri`. For an integration test use a fresh disposable PostgreSQL database whose name ends in `test`, an isolated Redis instance and the usual test environment variables. Run `npm run db:deploy` and then `npm -w @soloops/core run test:agents`. The integration test writes synthetic records and injects a fake provider transport. It exercises competing workers, task completion, message forwarding, encrypted storage, retries, cancellation and a routine handoff.
