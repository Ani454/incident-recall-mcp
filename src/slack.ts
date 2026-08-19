import { WebClient } from "@slack/web-api";

/**
 * Thin wrapper around Slack's Web API scoped to exactly what this server
 * needs: searching past incident discussion, pulling a full thread, and
 * posting a synthesized summary back to the channel.
 *
 * Kept deliberately narrow. An MCP server should expose the smallest set
 * of capabilities that does the job, not a full Slack API surface.
 */

export interface SlackMessage {
  ts: string;
  user: string | undefined;
  text: string;
  permalink?: string;
}

export interface ThreadReply extends SlackMessage {}

export class SlackIncidentClient {
  private client: WebClient;

  constructor(botToken: string) {
    this.client = new WebClient(botToken);
  }

  /**
   * Search a channel's history for messages matching a query. Used to find
   * prior incidents that look like the one currently in progress.
   *
   * Note: this uses Slack's search.messages API, which is keyword based.
   * It will not catch a differently-worded description of the same root
   * cause. That gap is intentional and documented in the README, this
   * tool augments Slack search with synthesis, it does not replace it
   * with semantic search.
   */
  async searchMessages(
    channel: string,
    query: string,
    maxResults: number = 5
  ): Promise<SlackMessage[]> {
    const fullQuery = `in:${channel} ${query}`;
    const result = await this.client.search.messages({
      query: fullQuery,
      count: maxResults,
      sort: "timestamp",
      sort_dir: "desc",
    });

    const matches = result.messages?.matches ?? [];

    return matches.map((m) => ({
      ts: m.ts ?? "",
      user: m.user,
      text: m.text ?? "",
      permalink: m.permalink,
    }));
  }

  /**
   * Fetch every reply in a thread so the caller (the AI model) has the
   * full back-and-forth to reason over, not just the parent message.
   */
  async getThreadReplies(
    channel: string,
    threadTs: string
  ): Promise<ThreadReply[]> {
    const result = await this.client.conversations.replies({
      channel,
      ts: threadTs,
    });

    const messages = result.messages ?? [];

    return messages.map((m) => ({
      ts: m.ts ?? "",
      user: m.user,
      text: m.text ?? "",
    }));
  }

  /**
   * Post a message back to a channel, used to hand off the synthesized
   * "here's what fixed it last time" summary to the on-call engineer.
   */
  async postMessage(channel: string, text: string): Promise<void> {
    await this.client.chat.postMessage({
      channel,
      text,
      unfurl_links: false,
    });
  }
}
