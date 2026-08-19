# Incident Recall MCP Server

An MCP (Model Context Protocol) server that lets an AI agent search past
on-call incident threads in Slack and post back a synthesized "this
happened before, here's what fixed it" summary, so the next engineer on
rotation doesn't start from zero.

## Why this exists

Slack's built-in search is genuinely good at exact keyword matching. What
it doesn't do is read five related threads, connect them, and hand you
one answer. During an active incident, nobody has time to open five
threads and piece it together themselves. This project closes that gap
using an AI agent as the synthesis layer, wired to Slack through MCP,
the same protocol used to connect AI agents to tools across platforms
like Slack, Teams, and other agentic surfaces.

This is scoped honestly: it's keyword search under the hood via Slack's
search API, not semantic search over embeddings. The value it adds is in
the synthesis step, not in outperforming Slack's search index. A future
version could add a vector store over incident history for true semantic
matching, that's a natural next step, deliberately left out here to keep
the scope realistic for a focused demo.

## How it works

An AI agent (Claude, in the demo recording) connects to this server over
MCP and gets three tools:

| Tool | What it does |
|---|---|
| `search_incident_history` | Searches a channel for messages matching the current issue |
| `get_thread_details` | Pulls the full reply chain for a candidate thread |
| `post_incident_summary` | Posts the synthesized resolution back to the channel |

**Example flow:** an engineer sees `payment-service timeout 504` and asks
the agent to check if this has happened before. The agent calls
`search_incident_history`, finds two candidate threads, calls
`get_thread_details` on the one that matches, reads what actually fixed
it last time, and calls `post_incident_summary` to post that answer back
to the channel, all without a human digging through Slack manually.

## Architecture

```
AI Agent (Claude) <--MCP (stdio)--> Incident Recall MCP Server <--Slack Web API--> Slack Workspace
```

- **Language:** TypeScript, using the official `@modelcontextprotocol/sdk`
- **Slack integration:** `@slack/web-api`, scoped to `search.messages`,
  `conversations.replies`, and `chat.postMessage`
- **Transport:** stdio for local/demo use; the tool logic is
  transport-agnostic and could be moved behind an HTTP transport for a
  Lambda/API Gateway deployment without changing the tool implementations
- **Validation:** all tool inputs are typed and validated with `zod`

## Project structure

```
src/
  index.ts   MCP server setup and the three tool definitions
  slack.ts   Slack API wrapper, scoped to only what the tools need
```

## Running it locally

```bash
npm install
npm run build

export SLACK_BOT_TOKEN=xoxb-your-token
npm start
```

Requires a Slack app with `search:read`, `channels:history`, and
`chat:write` scopes, installed to a workspace you control. See Slack's
[app setup docs](https://api.slack.com/authentication/basics) if you're
setting one up from scratch.

## What I'd build next

- Move from stdio transport to HTTP so this can run on AWS Lambda behind
  API Gateway, with EventBridge or SQS handling retry/backoff on Slack
  API rate limits
- Add a lightweight vector store (e.g. embeddings over historical
  incident threads) so search catches differently-worded descriptions of
  the same root cause, not just keyword matches
- Extend beyond Slack to a second surface (e.g. Microsoft Teams) behind
  the same tool interface, since the tools themselves don't assume
  Slack specifically, only `slack.ts` does

## Context

Built as a focused demo after a first conversation about the Workday
Everywhere team's work connecting Slack, Teams, and AI agentic platforms.
Scoped for one day: three tools, one Slack workspace, one real end-to-end
flow, recorded end to end rather than left as untested code.
