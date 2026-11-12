import 'server-only';
import { after } from 'next/server';

import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { Database } from '~/lib/database.types';
import { askModel } from '~/lib/server/model-service';

import { Language, MAX_MESSAGE, messageLength } from '../chat.schema';
import {
  ChatAnswer,
  ChatLink,
  ChatReply,
  LANGUAGE_TAGS,
  NEXT,
  REPLIES,
  emptyReply,
} from '../replies';
import { maskPrivate } from './mask';

const DATABASE_TIMEOUT_MS = 3000;

// From measure_content.py, on the score of the best row. The held-out path stays at least
// 99% right from 0.54 up, and the trained-wording lift of about 0.08 gives 0.62. A wrong
// answer is worse than a fallback, so this sits high in that range. The questions were
// synthetic, so measure again on real ones.
const SEARCH_THRESHOLD = 0.6;

// A near miss scores like a hit: 'MBA fee koto?' puts the undergraduate table first, with
// the graduate table 0.02 behind, and no threshold can see that. So rows this close sit
// under the answer, closed and never joined to it. On 12 hand-written fee questions this
// puts the right row on screen for 10. Half of all answers have such a row, which is why
// the reply still answers and does not stop to ask.
const RELATED_MARGIN = 0.05;
const RELATED_SHOWN = 2;

// A "not sure" reply offers rows from here up, closed, never as the answer. The held-out
// path of measure_content.py stays at least 99% right from 0.54. Below it the rows were
// noise on 2026-11-12: "amar biye kobe?" put the cafeteria at 0.42, and the Banglish
// "kalke versity khula?" put guest rooms first at 0.43, above the calendar rows.
const SUGGEST_FLOOR = 0.54;

// The page that lists every row of a kind, for an answer's "Open" link
const KIND_PAGES: Partial<Record<ContentRow['kind'], string>> = {
  admission: pathsConfig.app.admission,
  service: pathsConfig.app.services,
};

const GENERAL_CONTACT = 'contact-general';
const UNIVERSITY_CONTACT = 'https://metrouni.edu.bd/sites/university/contact';

const FIXED_TOPICS = ['greeting', 'thanks', 'bot_identity'] as const;

const NOT_YET_TOPICS = [
  'routine_today',
  'next_class',
  'class_room',
  'teacher_schedule',
  'free_room',
  'exam_date',
  'exam_seat',
  'next_bus',
  'live_bus',
  'bus_route',
];

const NOTICES_SHOWN = 3;

// Enough to reach back about a year of notices, and small enough to read per message
const NOTICES_SEARCHED = 300;

// Words that ask for a notice and do not say which one, in all three styles
const ASKING_WORDS =
  /^(?:about|ache|ase|ber|dao|dekhao|den|dise|find|for|give|have|khuje|khujchi|koi|koro|looking|naki|notices?|ghoshona|pacchi|please|search|show|the|where|নোটি[শস].*|ঘোষণা|খুঁজে|খুঁজছি|দাও|দেখাও|কোথায়|পাচ্ছি|বের|করো)$/u;

// A tie means the message did not tell these people apart, so show them, up to this many
const DIRECTORY_SHOWN = 3;

// "How many teachers" asks for a count, which no row holds. Sent to name search, "many"
// scored 0.375 against Manni and her card came back. Bare "koto" is left out: it also
// asks for an email or a fee.
const COUNT_WORDS =
  /\b(?:how many|koto ?jon|koy ?jon|total)\b|কত ?জন|কয় ?জন|মোট/iu;

type UnansweredReason =
  | 'low_confidence'
  | 'no_match'
  | 'no_content'
  | 'service_down';

type Understood = { language: Language; topic: string; confident: boolean };

type ContentRow =
  Database['public']['Functions']['ask_mu_search_content']['Returns'][number];

type Message = { text: string; language: Language; topic: string | null };

type RoutedMessage = Message & { topic: string };

const databaseTimeout = () => AbortSignal.timeout(DATABASE_TIMEOUT_MS);

function formatDate(
  value: string,
  language: Language,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'long' },
) {
  return new Intl.DateTimeFormat(language === 'bangla' ? 'bn-BD' : 'en-GB', {
    ...options,
    timeZone: 'Asia/Dhaka',
  }).format(new Date(value));
}

// After the reply, because a slow or failing write must never touch it (FR-CHT-07)
function logUnanswered(
  { text, language, topic }: Message,
  reason: UnansweredReason,
) {
  after(async () => {
    const { error } = await getSupabaseServerAdminClient()
      .from('chat_unanswered')
      .insert({ message: maskPrivate(text), reason, topic, language })
      .abortSignal(databaseTimeout());

    if (error) {
      console.error('Could not log an unanswered question', error.code);
    }
  });
}

/**
 * The contact of an approved row of the topic, then the general one. The directory topics
 * skip straight to the general one, because their rows are people and an arbitrary
 * person's email is not an office contact. A flagged row may be out of date, so it is
 * not used here, where no warning would show beside it.
 */
async function officeContact(topic: string | null) {
  const general = `key.eq.${GENERAL_CONTACT}`;

  const { data, error } = await getSupabaseServerAdminClient()
    .from('content')
    .select('key, contact')
    .or(
      topic ? `and(topic.eq.${topic},kind.neq.directory),${general}` : general,
    )
    .not('last_reviewed_at', 'is', null)
    .not('contact', 'is', null)
    .eq('needs_review', false)
    .order('key')
    .abortSignal(databaseTimeout());

  if (error) {
    console.error('Could not load a contact', error.code);
  }

  const rows = data ?? [];

  return (rows.find(({ key }) => key !== GENERAL_CONTACT) ?? rows[0])?.contact;
}

async function withContact(
  { language, topic }: Message,
  text: string,
  links: ChatLink[] = [],
): Promise<ChatReply> {
  const contact = await officeContact(topic).catch(() => null);

  return {
    ...emptyReply(language, text),
    contact: contact ?? null,
    links: contact
      ? links
      : [
          ...links,
          {
            href: UNIVERSITY_CONTACT,
            label: REPLIES[language].universityContact,
          },
        ],
  };
}

async function toAnswer(
  row: ContentRow,
  language: Language,
): Promise<ChatAnswer> {
  // A name must stay as the person writes it, and conversion can only guess a spelling.
  // The English card already reads as Banglish does: Latin script, the same labels.
  const inBangla =
    language === 'bangla' ||
    (language === 'banglish' && row.kind !== 'directory');

  const answer = {
    key: row.key,
    title: inBangla ? row.title_bn : row.title_en,
    text: inBangla ? row.body_bn : row.body_en,
    lang: LANGUAGE_TAGS[inBangla ? 'bangla' : 'english'],
    sourceUrl: row.source_url,
    reviewed: formatDate(row.last_reviewed_at, language),
    needsReview: row.needs_review,
    // A directory row carries its contact in the text
    contact: row.kind === 'directory' ? null : row.contact,
    page: KIND_PAGES[row.kind] ?? null,
  };

  if (language !== 'banglish' || !inBangla) {
    return answer;
  }

  const convert = (text: string) =>
    askModel<{ text: string }>('/banglish', { text });

  try {
    const [title, body] = await Promise.all([
      convert(answer.title),
      convert(answer.text),
    ]);

    return {
      ...answer,
      title: title.text,
      text: body.text,
      lang: LANGUAGE_TAGS.banglish,
    };
  } catch {
    // The AI spec's fallback: an answer in Bangla beats no answer
    return answer;
  }
}

async function answerFromRows(
  rows: ContentRow[],
  language: Language,
  links: ChatLink[] = [],
): Promise<ChatReply> {
  return {
    ...emptyReply(language, null),
    answers: await Promise.all(rows.map((row) => toAnswer(row, language))),
    links,
  };
}

async function findRows(text: string, topic: string | null) {
  const { vector } = await askModel<{ vector: number[] }>('/embed', {
    text,
    kind: 'query',
  });

  const { data, error } = await getSupabaseServerAdminClient()
    .rpc('ask_mu_search_content', {
      p_vector: JSON.stringify(vector),
      p_topic: topic ?? undefined,
      p_limit: 1 + RELATED_SHOWN,
      // A department the message names lifts the rows that name it (CSE, BBA, ...)
      p_query: text,
    })
    .abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Content search failed: ${error.code}`);
  }

  return data;
}

/** Not sure, with the office contact and any rows close enough to offer. */
async function unsure(message: Message, rows: ContentRow[]) {
  const reply = await withContact(message, REPLIES[message.language].unsure);
  const close = rows.filter(({ score }) => score >= SUGGEST_FLOOR);

  return close.length > 0
    ? {
        ...reply,
        related: (await answerFromRows(close, message.language)).answers,
      }
    : reply;
}

async function searchContent(message: RoutedMessage) {
  const data = await findRows(message.text, message.topic);
  const [best, ...others] = data;

  if (!best || best.score < SEARCH_THRESHOLD) {
    logUnanswered(message, 'no_match');

    return unsure(message, data);
  }

  const close = others.filter(
    ({ score }) =>
      score >= SEARCH_THRESHOLD && best.score - score < RELATED_MARGIN,
  );

  const reply = await answerFromRows([best, ...close], message.language);

  return {
    ...reply,
    answers: reply.answers.slice(0, 1),
    related: reply.answers.slice(1),
  };
}

async function searchDirectory(message: RoutedMessage) {
  const labels = REPLIES[message.language];
  const directory = {
    href: pathsConfig.app.directory,
    label: labels.directory,
  };

  const { data, error } = await getSupabaseServerAdminClient()
    .rpc('ask_mu_search_directory', {
      p_query: message.text,
      p_limit: DIRECTORY_SHOWN + 1,
    })
    .abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Directory search failed: ${error.code}`);
  }

  if (data.length === 0) {
    logUnanswered(message, 'no_match');

    return withContact(message, labels.unsure, [directory]);
  }

  const tied = data.filter(({ score }) => score === data[0]!.score);
  const more = tied.length > DIRECTORY_SHOWN;

  return answerFromRows(
    tied.slice(0, DIRECTORY_SHOWN),
    message.language,
    more
      ? [
          {
            href: await directoryHref(message.text),
            label: labels.fullList,
          },
        ]
      : [],
  );
}

/**
 * The Directory, searched for the department the message names, so "See the full list"
 * opens exactly that list. Only the department's name goes in the link, never the
 * message, because URLs reach the logs.
 */
async function directoryHref(text: string) {
  const department = (await departmentsIn(text))[0];

  return department
    ? `${pathsConfig.app.directory}?q=${encodeURIComponent(department)}`
    : pathsConfig.app.directory;
}

async function departmentsIn(text: string) {
  const { data, error } = await getSupabaseServerAdminClient()
    .rpc('ask_mu_departments_in', { p_text: text })
    .abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Department lookup failed: ${error.code}`);
  }

  return data;
}

/**
 * The approved teachers in the Directory, in the department the message names, or all.
 * "Lists", because the Directory holds the university's public pages, not its staff
 * records.
 */
async function countTeachers(message: RoutedMessage) {
  const admin = getSupabaseServerAdminClient();
  const labels = REPLIES[message.language];
  const department = (await departmentsIn(message.text))[0];

  let query = admin
    .from('content')
    .select('key', { count: 'exact', head: true })
    .eq('kind', 'directory')
    .eq('topic', 'find_teacher')
    .not('last_reviewed_at', 'is', null);

  if (department) {
    query = query.eq('office', department);
  }

  const { count, error } = await query.abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Teacher count failed: ${error.code}`);
  }

  if (!count) {
    logUnanswered(message, 'no_match');

    return withContact(message, labels.unsure, [
      { href: pathsConfig.app.directory, label: labels.directory },
    ]);
  }

  const number = new Intl.NumberFormat(
    message.language === 'bangla' ? 'bn-BD' : 'en-GB',
  ).format(count);

  const text = (department ? labels.teacherCountIn : labels.teacherCount)
    .replace('{count}', number)
    .replace('{department}', department ?? '');

  return {
    ...emptyReply(message.language, text),
    links: [
      {
        href: department
          ? `${pathsConfig.app.directory}?q=${encodeURIComponent(department)}`
          : pathsConfig.app.directory,
        label: labels.seeAll.replace('{count}', number),
      },
    ],
    count: number,
  };
}

type NoticeRow = {
  id: string;
  title: string;
  published_at: string | null;
  trust: Database['public']['Enums']['ask_mu_trust'];
};

/**
 * Titles with more of the message's words first, and newest first among equals. Titles,
 * because a word in a long body says little about what a notice is. This runs here and
 * not in a filter, because a filter would put the words of the message in a request URL,
 * and URLs reach the logs.
 */
function matchNotices(text: string, notices: NoticeRow[]) {
  const words = [
    ...new Set(
      text
        .normalize('NFC')
        .toLowerCase()
        .split(/[^\p{L}\p{M}\p{N}]+/u)
        .filter((word) => word.length >= 3 && !ASKING_WORDS.test(word)),
    ),
  ];

  return notices
    .map((notice) => {
      const title = notice.title.normalize('NFC').toLowerCase();

      return {
        notice,
        hits: words.filter((word) => title.includes(word)).length,
      };
    })
    .filter(({ hits }) => hits > 0)
    .sort((first, second) => second.hits - first.hits)
    .map(({ notice }) => notice);
}

async function findNotices({ text, language, topic }: RoutedMessage) {
  const labels = REPLIES[language];
  const search = topic === 'notice_search';

  const { data, error } = await getSupabaseServerClient()
    .from('notices')
    .select('id, title, published_at, trust')
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('id')
    .limit(search ? NOTICES_SEARCHED : NOTICES_SHOWN)
    .abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Notice search failed: ${error.code}`);
  }

  const matches = search ? matchNotices(text, data) : [];

  let intro = search ? labels.noMatch : labels.newest;

  if (matches.length > 0) {
    intro = labels.matching;
  } else if (data.length === 0) {
    intro = labels.noNotices;
  }

  return {
    ...emptyReply(language, intro),
    notices: (matches.length > 0 ? matches : data)
      .slice(0, NOTICES_SHOWN)
      .map((notice) => ({
        id: notice.id,
        title: notice.title,
        date: notice.published_at && formatDate(notice.published_at, language),
        day:
          notice.published_at &&
          formatDate(notice.published_at, language, { day: '2-digit' }),
        month:
          notice.published_at &&
          formatDate(notice.published_at, language, { month: 'short' }),
        unverified: notice.trust === 'unverified',
      })),
    links: [{ href: pathsConfig.app.notices, label: labels.allNotices }],
  };
}

async function route(message: RoutedMessage, confident: boolean) {
  const { language, topic } = message;
  const labels = REPLIES[language];

  const fixed = FIXED_TOPICS.find((name) => name === topic);

  if (fixed) {
    return emptyReply(language, labels[fixed]);
  }

  if (topic === 'out_of_scope') {
    return emptyReply(language, labels.decline);
  }

  if (!confident) {
    logUnanswered(message, 'low_confidence');

    return unsure(message, await findRows(message.text, null));
  }

  if (topic === 'find_teacher' && COUNT_WORDS.test(message.text)) {
    return countTeachers(message);
  }

  if (topic === 'find_teacher' || topic === 'find_office') {
    return searchDirectory(message);
  }

  if (topic === 'latest_notice' || topic === 'notice_search') {
    return findNotices(message);
  }

  if (NOT_YET_TOPICS.includes(topic)) {
    logUnanswered(message, 'no_content');

    return withContact(message, labels.notYet, [
      { href: pathsConfig.app.notices, label: labels.notices },
    ]);
  }

  return searchContent(message);
}

async function serviceDown(message: Message): Promise<ChatReply> {
  const labels = REPLIES[message.language];

  logUnanswered(message, 'service_down');

  const reply = await withContact(
    { ...message, topic: null },
    labels.serviceDown,
    [
      { href: pathsConfig.app.admission, label: labels.admission },
      { href: pathsConfig.app.services, label: labels.services },
      { href: pathsConfig.app.directory, label: labels.directory },
      { href: pathsConfig.app.notices, label: labels.notices },
    ],
  );

  return { ...reply, down: true };
}

export function refuse(language: Language, text: string): ChatReply {
  return { ...emptyReply(language, text), refused: true };
}

/**
 * The answer path of the design document. `language` is the style to use if the model
 * cannot be asked. Any failure of the model or the search takes the service-down row, so
 * a person always gets a reply. An error logged here holds a status or a code, never the
 * message, because the text only travels in request bodies.
 */
export async function answerMessage(
  text: string,
  language: Language,
): Promise<ChatReply> {
  const tooLong = messageLength(text) > MAX_MESSAGE;

  const understood = await askModel<Understood>('/understand', {
    // The start of a long message is enough to refuse it in its own style
    text: tooLong ? [...text.trim()].slice(0, MAX_MESSAGE).join('') : text,
  }).catch((error: Error) => {
    console.error('Model service failed:', error.message);

    return null;
  });

  if (tooLong) {
    const style = understood?.language ?? language;

    return refuse(style, REPLIES[style].tooLong);
  }

  if (!understood) {
    return serviceDown({ text, language, topic: null });
  }

  const message = {
    text,
    language: understood.language,
    topic: understood.topic,
  };

  try {
    const reply = await route(message, understood.confident);
    const asked = text.trim().toLowerCase();
    const next = NEXT[reply.count === null ? message.topic : 'count'];

    return {
      ...reply,
      // Never the question just asked, in whatever words it came
      next: (next?.[message.language] ?? []).filter(
        (question) => question.toLowerCase() !== asked,
      ),
    };
  } catch (error) {
    console.error('Chat search failed:', (error as Error).message);

    return serviceDown(message);
  }
}
