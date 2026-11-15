import 'server-only';
import { after } from 'next/server';

import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { Database } from '~/lib/database.types';
import { askModel } from '~/lib/server/model-service';

import { asksOwnResult, asksWhoBuilt, levelFirst, sameLevel } from '../asked';
import { Language, MAX_MESSAGE, messageLength } from '../chat.schema';
import {
  AskedDay,
  askedDay,
  covers,
  dhakaToday,
  mentions,
  namesWeeklyHolidays,
} from '../day';
import {
  ChatAnswer,
  ChatLink,
  ChatReply,
  LANGUAGE_TAGS,
  NEXT,
  REPLIES,
  emptyReply,
} from '../replies';
import { expandShortForms } from '../short-forms';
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

// From measure_taught.py: a new question against one an admin taught, both embedded as
// queries. Pairs of different topics stop at 0.92 on the stand-in and at 0.95 on the
// template lines, so only a near rewording of a taught question takes its row. Synthetic
// questions: measure again on real taught ones.
const TAUGHT_THRESHOLD = 0.95;

// The page that lists every row of a kind, for an answer's "Open" link
const KIND_PAGES: Partial<Record<ContentRow['kind'], string>> = {
  admission: pathsConfig.app.admission,
  service: pathsConfig.app.services,
};

const GENERAL_CONTACT = 'contact-general';
const EXAM_CONTACT = 'contact-exam';
const BUILDER_PROFILE = 'https://github.com/smrifat1411';
const UNIVERSITY_CONTACT = 'https://metrouni.edu.bd/sites/university/contact';
const KNOWLEDGE_FILES = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/knowledge_files/`;

const FIXED_TOPICS = ['greeting', 'thanks', 'bot_identity'] as const;

const NOT_YET_TOPICS = [
  'routine_today',
  'next_class',
  'class_room',
  'teacher_schedule',
  'free_room',
  'exam_date',
  'exam_seat',
];

const BUS_TOPICS = ['next_bus', 'live_bus', 'bus_route'];

// Routine questions get the newest class routines the website collector keeps (Batch 20).
// The topic network files "CSE routine" under exam_date, so the word counts as much as the
// topic; a message about an exam keeps the not-yet reply.
const ROUTINE_TOPICS = ['routine_today', 'next_class'];
const ROUTINE_WORDS = /\b(?:routines?|rutin)\b|রুটিন/iu;
const EXAM_WORDS =
  /\b(?:exams?|final|mid|midterm|seat|porikkha|poriksha)\b|পরীক্ষা/iu;

// Enough to hold every department's latest routine; older ones are a term or more behind
const ROUTINES_READ = 50;

// ask_mu_department_names' offices as the notice model's departments.
// NOTE: a hand copy of the SQL list; a renamed office only loses the department filter
const DEPARTMENT_CODES: Record<
  string,
  Database['public']['Enums']['ask_mu_department']
> = {
  'Department of Computer Science & Engineering': 'cse',
  'Department of Electrical & Electronic Engineering': 'eee',
  'Department of Software Engineering': 'swe',
  'Department of Data Science': 'ds',
  'Department of Business Administration': 'bba',
  'Department of Economics': 'eco',
  'Department of English': 'eng',
  'Department of Law & Justice': 'law',
};

// Bus notices, by their titles. "bus" alone, because "business" holds it; বাস alone,
// because বাসা is a home and বিশ্বাস is trust.
const BUS_WORDS =
  /\b(?:bus|buses|shuttle|transport)\b|(?<![\p{L}\p{M}])(?:বাস(?:ের|গুলো|ে)?|পরিবহন)(?![\p{L}\p{M}])/iu;

// A question about a day goes to the day answer when its topic is the calendar, or when it
// asks whether something is open or closed, which "kalke versity khula?" does at 0.51.
const DAY_TOPICS = ['academic_calendar'];
const OPEN_WORDS =
  /\b(?:open|opened|close|closed|off|holiday|holidays|khola|khula|khole|bondho|bondo|bandho|chuti|chhuti|suti|shuti)\b|খোলা|খোলে|বন্ধ|ছুটি/iu;

// Notices this recent are read for a day; older ones rarely speak of a coming day
const NOTICE_DAYS = 60;
const NOTICES_READ = 120;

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

// What the question log keeps: a question, so not small talk or a refused message (Batch 19c)
export type KeptOutcome =
  | 'answered'
  | 'unsure'
  | 'not_yet'
  | 'declined'
  | 'personal'
  | 'service_down';

// How a reply ended, for the analytics event (Batch 21)
export type ChatOutcome =
  | 'answered'
  | 'unsure'
  | 'not_yet'
  | 'declined'
  | 'small_talk'
  | 'refused'
  | 'service_down';

// What the event records about a reply: never the message
export type ChatEventFacts = {
  language: Language;
  topic: string | null;
  outcome: ChatOutcome;
  contentKey: string | null;
};

const MISSED: Record<UnansweredReason, ChatOutcome> = {
  low_confidence: 'unsure',
  no_match: 'unsure',
  no_content: 'not_yet',
  service_down: 'service_down',
};

// `reading` is the text with mistyped words put back, when the model was surer of it
type Understood = {
  language: Language;
  topic: string;
  confident: boolean;
  reading?: string;
};

type ContentRow =
  Database['public']['Functions']['ask_mu_search_content']['Returns'][number];

// `reading` is what content search embeds; directory and notice search take the text,
// with short forms written out. `said` is the message as typed, which is what is logged.
// `missed` is set when the question is logged as unanswered, so the event says why;
// `declined` when it asks for what Ask MU never holds, such as a person's own result.
// `vectors` holds each text embedded once, since the taught lookup and search often share one.
type Message = {
  text: string;
  said: string;
  reading: string;
  language: Language;
  topic: string | null;
  missed?: UnansweredReason;
  declined?: boolean;
  vectors?: Map<string, Promise<number[]>>;
  // The answer just before, for a follow-on ("urgent hole?")
  previous?: Previous;
};

export type Previous = { key: string; question: string };

// The fields an answer card shows
type ShownRow = Pick<
  ContentRow,
  | 'key'
  | 'kind'
  | 'title_en'
  | 'title_bn'
  | 'body_en'
  | 'body_bn'
  | 'source_url'
  | 'last_reviewed_at'
  | 'auto_approved'
  | 'needs_review'
  | 'contact'
> &
  // Only search returns where an uploaded row came from
  Partial<Pick<ContentRow, 'source_name' | 'source_file' | 'source_page'>>;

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

function formatNumber(value: number, language: Language) {
  return new Intl.NumberFormat(
    language === 'bangla' ? 'bn-BD' : 'en-US',
  ).format(value);
}

// After the reply, because a slow or failing write must never touch it (FR-CHT-07)
function logUnanswered(message: Message, reason: UnansweredReason) {
  const { said, language, topic } = message;

  message.missed = reason;

  after(async () => {
    const { error } = await getSupabaseServerAdminClient()
      .from('chat_unanswered')
      .insert({ message: maskPrivate(said), reason, topic, language })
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
  row: ShownRow,
  language: Language,
): Promise<ChatAnswer> {
  // A name must stay as the person writes it, and conversion can only guess a spelling.
  // The English card already reads as Banglish does: Latin script, the same labels.
  const wantsBangla =
    language === 'bangla' ||
    (language === 'banglish' && row.kind !== 'directory');
  // An uploaded row may hold one language only: it is shown as it is, and says so
  const hasBangla = Boolean(row.title_bn && row.body_bn);
  const hasEnglish = Boolean(row.title_en && row.body_en);
  const inBangla = wantsBangla ? hasBangla || !hasEnglish : !hasEnglish;
  const labels = REPLIES[language];
  const file = row.source_file
    ? `${KNOWLEDGE_FILES}${row.source_file}${row.source_page ? `#page=${row.source_page}` : ''}`
    : null;

  const answer = {
    key: row.key,
    title: (inBangla ? row.title_bn : row.title_en) ?? '',
    text: (inBangla ? row.body_bn : row.body_en) ?? '',
    lang: LANGUAGE_TAGS[inBangla ? 'bangla' : 'english'],
    sourceUrl: file ?? row.source_url,
    sourceLabel:
      file && row.source_name
        ? row.source_page
          ? `${row.source_name}, ${labels.page} ${formatNumber(row.source_page, language)}`
          : row.source_name
        : null,
    onlyIn:
      inBangla === wantsBangla
        ? null
        : inBangla
          ? ('bn' as const)
          : ('en' as const),
    reviewed: formatDate(row.last_reviewed_at, language),
    auto: row.auto_approved,
    needsReview: row.needs_review,
    // A directory row carries its contact in the text
    contact: row.kind === 'directory' ? null : row.contact,
    page: KIND_PAGES[row.kind] ?? null,
    lines: [] as number[],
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

/**
 * The lines of an answer that answer the question, and whether the question follows on
 * from it (Batch 19d, `/lines`). The service reads the text as shown with the row's other
 * styles, so a Banglish reply is read with its Bangla and English. On any failure the
 * whole answer shows, as before.
 */
async function readLines(answer: ChatAnswer, row: ShownRow, question: string) {
  const texts = [answer.text, row.body_bn, row.body_en].filter(
    (text, index, all): text is string =>
      Boolean(text) && all.indexOf(text) === index,
  );

  try {
    return await askModel<{ lines: number[]; follows: boolean }>('/lines', {
      question,
      texts,
    });
  } catch (error) {
    console.error('Line picking failed:', (error as Error).message);

    return { lines: [], follows: false };
  }
}

// `question`: pick the lines of the first answer that answer it
async function answerFromRows(
  rows: ShownRow[],
  language: Language,
  links: ChatLink[] = [],
  question?: string,
): Promise<ChatReply> {
  const answers = await Promise.all(rows.map((row) => toAnswer(row, language)));

  if (question && answers[0]) {
    const { lines } = await readLines(answers[0], rows[0]!, question);

    answers[0] = { ...answers[0], lines };
  }

  return { ...emptyReply(language, null), answers, links };
}

/**
 * A message that found nothing alone may follow on from the answer just before it
 * ("urgent hole?" after the transcript fees, "শুক্রবার?" after the library hours). It
 * takes that answer only when every word of it is in the answer and one is rare there
 * (lines.py), so "What is the hostel fee?" never gets the transcript fees.
 */
async function followOn(message: RoutedMessage): Promise<ChatReply | null> {
  const { previous, language } = message;

  if (!previous) {
    return null;
  }

  const [row] = await approvedRows([previous.key], 'key');

  if (!row) {
    return null;
  }

  const answer = await toAnswer(row, language);
  const { lines, follows } = await readLines(answer, row, message.reading);

  return follows
    ? {
        ...emptyReply(language, null),
        answers: [{ ...answer, lines }],
        followsOn: previous.question,
      }
    : null;
}

function embed(message: Message, text: string) {
  message.vectors ??= new Map();

  let vector = message.vectors.get(text);

  if (!vector) {
    vector = askModel<{ vector: number[] }>('/embed', {
      text,
      kind: 'query',
    }).then((result) => result.vector);
    message.vectors.set(text, vector);
  }

  return vector;
}

async function findRows(message: Message, topic: string | null) {
  const text = message.reading;

  const { data, error } = await getSupabaseServerAdminClient()
    .rpc('ask_mu_search_content', {
      p_vector: JSON.stringify(await embed(message, text)),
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
  const data = await findRows(message, message.topic);

  if (!data[0] || data[0].score < SEARCH_THRESHOLD) {
    const on = await followOn(message);

    if (on) {
      return on;
    }

    logUnanswered(message, 'no_match');

    return unsure(message, data);
  }

  return answerBest(message, data);
}

/** The best row as the answer, with any as close under it. */
async function answerBest(
  { text, reading, language }: Message,
  data: ContentRow[],
) {
  const [best, ...others] = data as [ContentRow, ...ContentRow[]];
  const close = others.filter(
    ({ score }) =>
      score >= SEARCH_THRESHOLD && best.score - score < RELATED_MARGIN,
  );

  const reply = await answerFromRows(
    levelFirst(text, [best, ...close]),
    language,
    [],
    reading,
  );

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
    notices: noticeCards(matches.length > 0 ? matches : data, language),
    links: [{ href: pathsConfig.app.notices, label: labels.allNotices }],
  };
}

/**
 * The newest class routines, those of the department the message names first. A card
 * opens the notice, which holds the PDF. Null when none are collected.
 */
async function findRoutines(message: RoutedMessage): Promise<ChatReply | null> {
  const [{ data, error }, offices] = await Promise.all([
    getSupabaseServerClient()
      .from('notices')
      .select('id, title, published_at, trust, department')
      .like('original_url', '%/class_routine/%')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('id')
      .limit(ROUTINES_READ)
      .abortSignal(databaseTimeout()),
    departmentsIn(message.text),
  ]);

  if (error) {
    throw new Error(`Routine lookup failed: ${error.code}`);
  }

  if (data.length === 0) {
    return null;
  }

  const code = offices[0] ? DEPARTMENT_CODES[offices[0]] : undefined;
  const theirs = data.filter((notice) => notice.department === code);
  const labels = REPLIES[message.language];

  return {
    ...emptyReply(message.language, labels.routines),
    notices: noticeCards(theirs.length > 0 ? theirs : data, message.language),
    links: [
      {
        href: `${pathsConfig.app.notices}?q=routine`,
        label: labels.allRoutines,
      },
    ],
  };
}

function noticeCards(notices: NoticeRow[], language: Language) {
  return notices.slice(0, NOTICES_SHOWN).map((notice) => ({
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
  }));
}

/** Approved rows of these topics (or keys); a taught key may be an upload's row. */
async function approvedRows(values: string[], by: 'topic' | 'key' = 'topic') {
  const { data, error } = await getSupabaseServerAdminClient()
    .from('content')
    .select(
      'key, kind, title_en, title_bn, body_en, body_bn, source_url, last_reviewed_at, auto_approved, needs_review, contact, source_page, knowledge_sources(name, file_path)',
    )
    .in(by, values)
    .not('last_reviewed_at', 'is', null)
    .order('key')
    .abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Row lookup failed: ${error.code}`);
  }

  return data.map(({ knowledge_sources: source, ...row }) => ({
    ...row,
    source_name: source?.name ?? null,
    source_file: source?.file_path ?? null,
  })) as ShownRow[];
}

/**
 * The row an admin taught a question this close to (Batch 19c). Embedded as typed, as the
 * taught question was. The database keeps to questions naming the same departments, and
 * the level is checked here, because "MBA fee koto?" and "BBA fee koto?" score as one.
 */
async function taughtRow(message: Message) {
  const { data, error } = await getSupabaseServerAdminClient()
    .rpc('ask_mu_taught_match', {
      p_vector: JSON.stringify(await embed(message, message.text)),
      p_query: message.text,
    })
    .abortSignal(databaseTimeout());

  if (error) {
    throw new Error(`Taught lookup failed: ${error.code}`);
  }

  const [match] = data;

  if (
    !match ||
    match.score < TAUGHT_THRESHOLD ||
    !sameLevel(match.question, message.text)
  ) {
    return null;
  }

  const [row] = await approvedRows([match.content_key], 'key');

  return row ?? null;
}

/**
 * What the reviewed calendar and the recent notices say about the day asked. Nothing is
 * worked out beyond the date: the lines are quoted, so the person reads "Victory Day" or
 * "classes closed" in the university's own words, with the source under it. Banglish
 * quotes the English text, which is in its script.
 */
async function answerDay(message: RoutedMessage, day: AskedDay) {
  const { language } = message;
  const labels = REPLIES[language];
  const since = new Date(Date.now() - NOTICE_DAYS * 86_400_000).toISOString();

  const [rows, notices] = await Promise.all([
    approvedRows(DAY_TOPICS),
    getSupabaseServerClient()
      .from('notices')
      .select('id, title, body, published_at, trust')
      .gte('published_at', since)
      .order('published_at', { ascending: false })
      .order('id')
      .limit(NOTICES_READ)
      .abortSignal(databaseTimeout())
      .then(({ data, error }) => {
        if (error) {
          throw new Error(`Notice lookup failed: ${error.code}`);
        }

        return data;
      }),
  ]);

  const quoted = rows
    .map((row) => ({
      row,
      lines: mentions(
        language === 'bangla' ? row.body_bn : row.body_en,
        day.date,
      ),
    }))
    .filter(({ lines }) => lines.length > 0);

  const noticed = notices.filter(
    ({ title, body }) =>
      mentions(`${title}\n${body ?? ''}`, day.date).length > 0,
  );

  const name = {
    today: labels.dayToday,
    tomorrow: labels.dayTomorrow,
    dayAfter: labels.dayAfter,
    yesterday: labels.dayYesterday,
  };

  const parts = [
    labels.dayIs
      .replace('{day}', day.relative ? name[day.relative] : labels.dayThat)
      .replace(
        '{date}',
        formatDate(`${day.date}T12:00:00+06:00`, language, {
          dateStyle: 'full',
        }),
      ),
  ];

  if (quoted.length > 0) {
    parts.push(
      [
        labels.calendarSays,
        ...quoted.flatMap(({ lines }) => lines.map((line) => `• ${line}`)),
      ].join('\n'),
    );
  }

  if (noticed.length > 0) {
    parts.push(labels.noticesSay);
  } else if (quoted.length === 0) {
    parts.push(
      // Without the weekly holidays a Friday would read as a working day
      rows.some(({ body_en }) => namesWeeklyHolidays(body_en)) &&
        rows.some(({ body_en }) => covers(body_en, day.date))
        ? labels.nothingListed
        : labels.notCovered,
    );
  }

  return {
    ...(await answerFromRows(
      quoted.map(({ row }) => row),
      language,
    )),
    text: parts.join('\n\n'),
    notices: noticeCards(noticed, language),
    links: [{ href: pathsConfig.app.notices, label: labels.allNotices }],
  };
}

/**
 * No bus times or live location exist to give, so the reply says so and shows what is
 * public: approved bus rows (the transport office) and the newest bus notices. A schedule
 * from the Transport Pool becomes rows of these topics and shows here.
 */
async function answerBus(message: RoutedMessage) {
  const { language } = message;
  const labels = REPLIES[language];

  logUnanswered(message, 'no_content');

  const [rows, notices] = await Promise.all([
    approvedRows(BUS_TOPICS),
    getSupabaseServerClient()
      .from('notices')
      .select('id, title, published_at, trust')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('id')
      .limit(NOTICES_SEARCHED)
      .abortSignal(databaseTimeout())
      .then(({ data, error }) => {
        if (error) {
          throw new Error(`Notice lookup failed: ${error.code}`);
        }

        return data.filter(({ title }) => BUS_WORDS.test(title));
      }),
  ]);

  const links = [{ href: pathsConfig.app.notices, label: labels.allNotices }];

  // A bus row carries the transport office, so a general contact would only repeat it
  const reply =
    rows.length > 0
      ? await answerFromRows(rows, language, links)
      : await withContact(message, labels.bus, links);

  return {
    ...reply,
    text: labels.bus,
    notices: noticeCards(notices, language),
  };
}

async function route(message: RoutedMessage, confident: boolean) {
  if (asksWhoBuilt(message.text)) {
    message.topic = 'bot_identity';
  }

  const { language, topic } = message;
  const labels = REPLIES[language];

  const fixed = FIXED_TOPICS.find((name) => name === topic);

  if (fixed) {
    return {
      ...emptyReply(language, labels[fixed]),
      // People ask who built Ask MU ("developer aura", live on 2026-11-13)
      links:
        fixed === 'bot_identity'
          ? [{ href: BUILDER_PROFILE, label: labels.builder }]
          : [],
    };
  }

  if (asksOwnResult(message.text)) {
    return ownResult(message);
  }

  // An admin's teaching answers whatever the topic, as it was taught for a miss
  const taught = await taughtRow(message);

  if (taught) {
    return answerFromRows([taught], language, [], message.reading);
  }

  if (topic === 'out_of_scope') {
    return (await followOn(message)) ?? emptyReply(language, labels.decline);
  }

  const day = askedDay(message.text, dhakaToday());

  if (
    day &&
    (DAY_TOPICS.includes(topic) || OPEN_WORDS.test(message.text)) &&
    !BUS_TOPICS.includes(topic)
  ) {
    return answerDay(message, day);
  }

  if (!confident) {
    const on = await followOn(message);

    if (on) {
      return on;
    }

    logUnanswered(message, 'low_confidence');

    return unsure(message, await findRows(message, null));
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

  if (BUS_TOPICS.includes(topic)) {
    return answerBus(message);
  }

  if (NOT_YET_TOPICS.includes(topic)) {
    // An admin's upload has no topic, so it can answer what no topic covers yet (Batch 19b)
    const rows = await findRows(message, topic);

    if (rows[0] && rows[0].score >= SEARCH_THRESHOLD) {
      return answerBest(message, rows);
    }

    const asksRoutine =
      (ROUTINE_TOPICS.includes(topic) || ROUTINE_WORDS.test(message.reading)) &&
      !EXAM_WORDS.test(message.reading);
    const routines = asksRoutine ? await findRoutines(message) : null;

    if (routines) {
      return routines;
    }

    const on = await followOn(message);

    if (on) {
      return on;
    }

    logUnanswered(message, 'no_content');

    return withContact(message, labels.notYet, [
      { href: pathsConfig.app.notices, label: labels.notices },
    ]);
  }

  return searchContent(message);
}

/**
 * A person's own result or CGPA is personal, and Ask MU holds none ("Current cgpa" was
 * not sure live). The exams office's row, and the Directory for the department office.
 */
async function ownResult(message: RoutedMessage) {
  const labels = REPLIES[message.language];
  const links = [{ href: pathsConfig.app.directory, label: labels.directory }];

  message.declined = true;

  const rows = await approvedRows([EXAM_CONTACT], 'key');

  return rows.length > 0
    ? {
        ...(await answerFromRows(rows, message.language, links)),
        text: labels.ownResult,
      }
    : withContact(message, labels.ownResult, links);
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
  previous?: Previous,
): Promise<{
  reply: ChatReply;
  event: ChatEventFacts;
  kept: KeptOutcome | null;
}> {
  const tooLong = messageLength(text) > MAX_MESSAGE;
  const expanded = expandShortForms(text);

  const understood = await askModel<Understood>('/understand', {
    // The start of a long message is enough to refuse it in its own style
    text: tooLong ? [...text.trim()].slice(0, MAX_MESSAGE).join('') : expanded,
  }).catch((error: Error) => {
    console.error('Model service failed:', error.message);

    return null;
  });

  if (tooLong) {
    const style = understood?.language ?? language;

    return {
      reply: refuse(style, REPLIES[style].tooLong),
      event: {
        language: style,
        topic: null,
        outcome: 'refused',
        contentKey: null,
      },
      kept: null,
    };
  }

  const message: Message = understood
    ? {
        text: expanded,
        said: text,
        reading: understood.reading ?? expanded,
        language: understood.language,
        topic: understood.topic,
        previous,
      }
    : { text: expanded, said: text, reading: expanded, language, topic: null };

  const reply = understood
    ? await answerUnderstood(message as RoutedMessage, understood.confident)
    : await serviceDown(message);

  const event = eventFacts(message, reply);

  return { reply, event, kept: keptOutcome(message, event) };
}

// The model understood it, so it has a topic
async function answerUnderstood(message: RoutedMessage, confident: boolean) {
  try {
    const reply = await route(message, confident);
    const asked = message.said.trim().toLowerCase();
    // A declined question has no topic to go on from
    const next = message.declined
      ? undefined
      : NEXT[reply.count === null ? message.topic : 'count'];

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

function eventFacts(message: Message, reply: ChatReply): ChatEventFacts {
  const { language, topic, missed, declined } = message;
  const fixed = FIXED_TOPICS.some((name) => name === topic);

  return {
    language,
    topic,
    outcome: missed
      ? MISSED[missed]
      : fixed
        ? 'small_talk'
        : // A taught row can answer what the model called out of scope (Batch 19c)
          declined || (topic === 'out_of_scope' && reply.answers.length === 0)
          ? 'declined'
          : 'answered',
    contentKey: reply.answers[0]?.key ?? null,
  };
}

function keptOutcome(
  { declined }: Message,
  { outcome }: ChatEventFacts,
): KeptOutcome | null {
  if (outcome === 'small_talk' || outcome === 'refused') {
    return null;
  }

  // The event counts both as declined; the log tells a personal question apart
  return declined ? 'personal' : outcome;
}
