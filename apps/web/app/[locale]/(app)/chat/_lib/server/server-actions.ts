'use server';

import { headers } from 'next/headers';

import { createSafeActionClient } from 'next-safe-action';

import { requireUser } from '@kit/supabase/require-user';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { MessageSchema, ReportSchema } from '../chat.schema';
import { REPLIES, styleWithoutModel } from '../replies';
import { answerMessage, refuse } from './answer';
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
async function senderKey() {
  const { data: user } = await requireUser(getSupabaseServerClient());

  if (user) {
    return `user:${user.id}`;
  }

  const forwarded = (await headers()).get('x-forwarded-for') ?? '';

  return `address:${forwarded.split(',').at(-1)?.trim().slice(0, 64)}`;
}

export const sendMessageAction = publicActionClient
  .inputSchema(MessageSchema)
  .action(async ({ parsedInput: { text, language } }) => {
    const style = styleWithoutModel(text, language);

    if (!allowMessage(await senderKey())) {
      return refuse(style, REPLIES[style].rateLimited);
    }

    return answerMessage(text, style);
  });

export const reportAnswerAction = publicActionClient
  .inputSchema(ReportSchema)
  .action(async ({ parsedInput: { message, answer, contentKey } }) => {
    // Public and written to the database, so it shares the limit on messages
    if (!allowMessage(await senderKey())) {
      return { saved: false };
    }

    // The text comes from the browser, so it is treated as typed text, answer included
    const { error } = await getSupabaseServerAdminClient()
      .from('chat_reports')
      .insert({
        message: maskPrivate(message),
        answer: maskPrivate(answer),
        content_key: contentKey,
      });

    if (error) {
      console.error('Could not save a chat report', error.code);
    }

    return { saved: !error };
  });
