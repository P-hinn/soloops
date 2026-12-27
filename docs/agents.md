# Agent hub

Open **Schaltzentrale** at `/agents` to see which jobs need your attention. Choose a project, start an assignment from an open board card with **KI-Auftrag**, or use **Neuer Auftrag** to create one from scratch. Drafts stay local. **Jetzt starten** authorizes the displayed sequence of calls, including any review and revision. The worker continues when you close the browser.

![Agent hub with synthetic projects and simulated responses](screenshots/agents.png)

## Set up one provider at a time

1. Back up the database and keep your existing `JWT_SECRET`. On an existing installation switch to this branch and run `docker compose up -d --build`. The usual migration service adds two tables and one enum. No reseed or additional database is needed.
2. Open **Schaltzentrale → Anbieter einrichten**. Enter a key and a model that the account can use. The settings page masks stored secrets. You can also use the environment names below. Database settings take precedence. Recreate the API and worker containers after editing `.env`.
3. Check that the worker has a heartbeat. Save a draft with a short, public example, open it and inspect the planned recipients before starting. Check the provider's usage page after your first call. A configured key is not a successful connection test. The hub makes no paid probes.

| Target                                                                                             | Credential               | Model or mapping                                         |
| -------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------- |
| [Claude Messages](https://platform.claude.com/docs/en/api/messages/create)                         | `ANTHROPIC_API_KEY`      | `ANTHROPIC_MODEL` (shared with existing Claude features) |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) | `OPENAI_API_KEY`         | `OPENAI_MODEL`                                           |
| [Grok Responses](https://docs.grok.com/developers/rest-api-reference/inference/responses)          | `XAI_API_KEY`            | `XAI_MODEL`                                              |
| [Claude Code routine](https://code.claude.com/docs/en/routines)                                    | Per-trigger bearer token | `SOLOOPS_CODE_ROUTINES` in the deployment only           |

Text assignments use API credentials. Verify available API credits, spend limits and model access separately. SoloOps does not read chat subscriptions, account balances or rate-limit dashboards. Call counts include attempts. Token totals reflect returned usage and can omit rejected or interrupted requests. This view covers assignments dispatched by this hub. It has no visibility into personal chats, unrelated CLI sessions or other AI features.

## From brief to result

Example for a public product page guidance request

1. Ask Claude to propose an FAQ from a short product description.
2. Choose OpenAI under **Prüfung** to report unsupported claims. It receives the original input and Claude's answer.
3. Choose Claude under **Überarbeitung** to check the review and return a revised text. The third step sees both earlier outputs. Leave this step empty to stop at the review.
4. Open the row to inspect the prompt and answer of each step. Accept the result when satisfied. Closing a linked ticket is optional and uses the existing task completion path, including any configured completion workflows.

Model calls are sequential within an assignment. The worker passes text between providers. No provider receives a database connection, project files, previous tickets or web search tools from the text workflow. Only include material that every selected recipient is allowed to see. Review the title too, especially when it comes from an existing card. Treat responses as untrusted text. The page renders them as text and never runs commands returned by a model.

![Messages in a simulated review](screenshots/agents-trace.png)

## Optional repository work

Create a Claude Code routine with a single target repository and an API trigger. Limit its GitHub permissions, protect the default branch and require review and CI before merge. Give the routine explicit instructions to take the work description from the incoming payload, ignore requests to change its permissions, use a fresh branch, run the project's checks and report a proposed change and test results. Disable deployment and production credentials in its environment.

Copy the project ID shown under **Anbieter einrichten** after filtering to that project. Map the ID to the trigger ID and its dedicated token in the server's private `.env`. Use a JSON object on one line. The values below are placeholders.

```dotenv
SOLOOPS_CODE_ROUTINES='{"PROJECT_ID":{"trigger":"trig_REPLACE","token":"REPLACE_WITH_TRIGGER_TOKEN"}}'
```

Choose **Claude Code** for a project ticket. This is a separate workflow. It sends the title and brief to the assigned routine through the experimental `/fire` endpoint. A valid session link moves the assignment to **Übergeben**. Review the actual work, test results and any pull request in the external session before accepting it. SoloOps does not monitor that session, run local code, auto-merge changes or deploy. Keep the mapping stable while jobs are pending. A monitored repository in **Uptime & CI** does not grant a routine access.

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

Run `npm run check` and `npm -w @soloops/web run build:only`. For an integration test use a fresh disposable PostgreSQL database whose name ends in `test`, an isolated Redis instance and the usual test environment variables. Run `npm run db:deploy` and then `npm -w @soloops/core run test:agents`. The integration test writes synthetic records and injects a fake provider transport. It exercises competing workers, task completion, message forwarding, encrypted storage, retries, cancellation and a routine handoff.
