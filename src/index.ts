#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { SlackIncidentClient } from "./slack.js";

/**
 * Incident Recall MCP Server
 * -----------------------------------------------------------------------
 * Exposes three tools to any MCP-compatible AI agent (Claude, an
 * internal assistant, a Slack bot, etc.) so that during an active
 * on-call incident, the agent can:
 *
 *   1. search_incident_history  - find past threads that look related
 *   2. get_thread_details       - pull the full back-and-forth of a match
 *   3. post_incident_summary    - write the synthesized answer back to
 *                                  the channel for the next responder
 *
 * The value here isn't search, Slack already does that well. It's
 * synthesis: turning three scattered threads into one "this happened
 * before, here's what fixed it" answer, in the flow of an active
 * incident. See README.md for the full writeup.
 */

const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN;

if (!SLACK_BOT_TOKEN) {
  console.error("Missing required env var: SLACK_BOT_TOKEN");
  process.exit(1);
}

const slack = new SlackIncidentClient(SLACK_BOT_TOKEN);

const server = new McpServer({
  name: "incident-recall-mcp",
  version: "1.0.0",
});

server.tool(
  "search_incident_history",
  "Search a Slack on-call channel for past messages related to a current " +
    "incident (e.g. an error message, service name, or symptom). Returns " +
    "candidate threads that may describe the same or a similar issue. " +
    "This is keyword search, not semantic search, so try a few phrasings " +
    "of the query if the first search comes back empty.",
  {
    channel: z
      .string()
      .describe("Slack channel ID or name to search, e.g. C0123456 or on-call-eng"),
    query: z
      .string()
      .describe("Keywords describing the current issue, e.g. 'payment service timeout 504'"),
    maxResults: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5)
      .describe("Maximum number of matching messages to return"),
  },
  async ({ channel, query, maxResults }) => {
    const matches = await slack.searchMessages(channel, query, maxResults);

    if (matches.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: `No past messages found in ${channel} matching "${query}". Try broader or different keywords.`,
          },
        ],
      };
    }

    const summary = matches
      .map(
        (m, i) =>
          `${i + 1}. [ts:${m.ts}] ${m.text.slice(0, 200)}${
            m.permalink ? `\n   link: ${m.permalink}` : ""
          }`
      )
      .join("\n\n");

    return {
      content: [
        {
          type: "text",
          text: `Found ${matches.length} candidate message(s) in ${channel}:\n\n${summary}`,
        },
      ],
    };
  }
);

server.tool(
  "get_thread_details",
  "Fetch the full reply chain for a specific Slack thread, identified by " +
    "its parent message timestamp. Use this after search_incident_history " +
    "to read the entire discussion, including whatever resolution was " +
    "eventually posted, before synthesizing an answer.",
  {
    channel: z.string().describe("Slack channel ID or name the thread lives in"),
    threadTs: z
      .string()
      .describe("Timestamp (ts) of the thread's parent message, from search_incident_history"),
  },
  async ({ channel, threadTs }) => {
    const replies = await slack.getThreadReplies(channel, threadTs);

    if (replies.length === 0) {
      return {
        content: [
          { type: "text", text: `No messages found for thread ${threadTs} in ${channel}.` },
        ],
      };
    }

    const transcript = replies
      .map((r, i) => `[${i}] ${r.user ?? "unknown"}: ${r.text}`)
      .join("\n");

    return {
      content: [{ type: "text", text: transcript }],
    };
  }
);

server.tool(
  "post_incident_summary",
  "Post a synthesized summary back to a Slack channel, for the current " +
    "on-call responder. Use this once you've reviewed past threads and " +
    "identified what fixed a similar issue before. Keep it short: what " +
    "happened, what fixed it, who to loop in if it doesn't work this time.",
  {
    channel: z.string().describe("Slack channel ID or name to post the summary to"),
    summary: z
      .string()
      .describe("The synthesized summary text to post, written for a human on-call engineer"),
  },
  async ({ channel, summary }) => {
    await slack.postMessage(channel, summary);
    return {
      content: [{ type: "text", text: `Posted summary to ${channel}.` }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Incident Recall MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting MCP server:", err);
  process.exit(1);
});
