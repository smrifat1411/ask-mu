'use server';

import { headers } from 'next/headers';
import { after } from 'next/server';

import { createSafeActionClient } from 'next-safe-action';

import { requireUser } from '@kit/supabase/require-user';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import {
  Channel,
  MessageSchema,
  ReportSchema,
  VoteSchema,
} from '../chat.schema';
import { REPLIES, styleWithoutModel } from '../replies';
import { ChatEventFacts, KeptOutcome, answerMessage, refuse } from './answer';
import { maskPrivate } from './mask';
import { allowMessage } from './rate-limit';

// Guests chat with no login, and the kit exports only a client that needs one.
// The error stays fixed, because a thrown message could carry what the person typed.
const publicActionClient = createSafeActionClient({
  handleServerError: (error) => {
    console.error('Chat action failed:', error.name);

    return 'ask_mu_unknown';
  },
});

/**
 * Who a message counts against. Caddy ignores any X-Forwarded-For a client sends and
 * writes the address it saw, so behind it the last entry is the hop to trust, and anything
 * to its left came from outside. This needs the app reachable through Caddy only. With a
 * CDN in front of Caddy the last entry would be the CDN, so that needs trusted_proxies
 * there and the client_ip it parses. The length cap keeps a forged header from
 * growing the limiter.
 */
async function sender() {
  const { data: user } = await requireUser(getSupabaseServerClient());

  if (user) {
    return { key: `user:${user.id}`, account: user.id };
  }

  const forwarded = (await headers()).get('x-forwarded-for') ?? '';

  return {
    key: `address:${networkOf(forwarded.split(',').at(-1)!.trim().slice(0, 64))}`,
    account: null,
  };
}

/**
 * One analytics event per reply, after it is sent (FR-CHT-07). The database hashes the
 * sender with the day's salt and keeps no account or address (Batch 21).
 */
function logChatEvent(
  from: { key: string; account: string | null },
  channel: Channel,
  ms: number,
  { language, topic, outcome, contentKey }: ChatEventFacts,
) {
  after(async () => {
    const { error } = await getSupabaseServerAdminClient().rpc(
      'ask_mu_log_chat_event',
      {
        p_sender: from.key,
        p_account: from.account as string,
        p_channel: channel,
        p_language: language,
        p_topic: topic as string,
        p_outcome: outcome,
        p_content_key: contentKey as string,
        p_ms: ms,
      },
    );

    if (error) {
      console.error('Could not log a chat event', error.code);
    }
  });
}

/**
 * Every question goes in the log for 90 days, masked, after the reply (Batch 19c). Its own
 * insert, with nothing of the event's, so the two cannot be joined by an id.
 */
function logQuestion(
  text: string,
  { language, topic, contentKey }: ChatEventFacts,
  outcome: KeptOutcome,
) {
  after(async () => {
    const { error } = await getSupabaseServerAdminClient()
      .from('chat_questions')
      .insert({
        message: maskPrivate(text),
        language,
        topic,
        outcome,
        content_key: contentKey,
      });

    if (error) {
      console.error('Could not log a question', error.code);
    }
  });
}

/**
 * An IPv6 provider gives one home or phone a whole /64, so the first four groups are
 * the sender. Keyed on the full address, one person could step through addresses and
 * never meet the limit. An IPv4 address, mapped into IPv6 or not, stays itself.
 */
function networkOf(address: string) {
  if (address.includes('.') || !address.includes(':')) {
    return address.slice(address.lastIndexOf(':') + 1);
  }

  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = Array<string>(Math.max(0, 8 - left.length - right.length));

  const groups =
    tail === undefined ? left : [...left, ...zeros.fill('0'), ...right];

  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

export const sendMessageAction = publicActionClient
  .inputSchema(MessageSchema)
  .action(async ({ parsedInput: { text, language, channel, previous } }) => {
    const style = styleWithoutModel(text, language);
    const from = await sender();

    // ponytail: a rate-limited message is not counted, so a flood writes no rows
    if (!allowMessage(from.key)) {
      return refuse(style, REPLIES[style].rateLimited);
    }

    const started = performance.now();
    const { reply, event, kept } = await answerMessage(text, style, previous);

    logChatEvent(from, channel, Math.round(performance.now() - started), event);

    if (kept) {
      logQuestion(text, event, kept);
    }

    return reply;
  });

// Public and written to the database, so votes share the limit on messages
async function vote(contentKey: string, helpful: boolean) {
  if (!allowMessage((await sender()).key)) {
    return false;
  }

  const { error } = await getSupabaseServerAdminClient()
    .from('chat_votes')
    .insert({ content_key: contentKey, helpful });

  if (error) {
    console.error('Could not save a vote', error.code);
  }

  return !error;
}

// 👍 is only counted
export const helpfulAction = publicActionClient
  .inputSchema(VoteSchema)
  .action(async ({ parsedInput: { contentKey } }) => ({
    saved: await vote(contentKey, true),
  }));

// 👎 is counted, and the question kept, masked, for the admin's To do
export const reportAnswerAction = publicActionClient
  .inputSchema(ReportSchema)
  .action(
    async ({ parsedInput: { message, answer, contentKey, reason, note } }) => {
      if (!(await vote(contentKey, false))) {
        return { saved: false };
      }

      // The text comes from the browser, so it is treated as typed text, answer included
      const { error } = await getSupabaseServerAdminClient()
        .from('chat_reports')
        .insert({
          message: maskPrivate(message),
          answer: maskPrivate(answer),
          content_key: contentKey,
          reason,
          // Masking can lengthen it, and the column holds 500
          note: note ? maskPrivate(note).slice(0, 500) : null,
        });

      if (error) {
        console.error('Could not save a chat report', error.code);
      }

      return { saved: !error };
    },
  );
