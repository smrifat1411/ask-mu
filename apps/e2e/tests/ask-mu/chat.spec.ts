import { createClient } from '@supabase/supabase-js';

import { Locator, Page, expect, test } from '@playwright/test';

import { dhakaToday } from '../../../web/app/[locale]/(app)/chat/_lib/day';
import { AccountsPageObject } from './accounts.po';

import { execFileSync } from 'node:child_process';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321',
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);

const MODEL_URL = 'http://127.0.0.1:8100';

// Letters only, so masking leaves it alone and a log row can still be found by it
const TAG = `zq${Array.from({ length: 10 }, () =>
  String.fromCharCode(97 + Math.floor(Math.random() * 26)),
).join('')}`;

const SOURCE = 'https://metrouni.edu.bd/sites/admission/test-page';
const REVIEWED = '2026-03-15T06:00:00+06:00';
const UNIVERSITY_CONTACT = 'https://metrouni.edu.bd/sites/university/contact';

const FEES = {
  key: `${TAG}-fees`,
  kind: 'admission',
  topic: 'fees',
  title_en: 'Undergraduate tuition fees',
  title_bn: 'স্নাতক টিউশন ফি',
  body_en:
    'Undergraduate tuition fees at Metropolitan University.\nTuition fee per credit: Tk 3,250\nAdmission fee: Tk 15,500',
  body_bn:
    'মেট্রোপলিটন ইউনিভার্সিটির স্নাতক টিউশন ফি।\nপ্রতি ক্রেডিটের টিউশন ফি: ৩,২৫০ টাকা\nভর্তি ফি: ১৫,৫০০ টাকা',
  contact: 'accounts@metrouni.edu.bd, Ext. 118',
};

const LIBRARY = {
  key: `${TAG}-library`,
  kind: 'service',
  topic: 'library',
  needs_review: true,
  title_en: 'Library opening hours',
  title_bn: 'লাইব্রেরি খোলার সময়',
  body_en:
    'The Central Library opens from 9:00 am to 8:00 pm, Saturday to Thursday.',
  body_bn:
    'কেন্দ্রীয় লাইব্রেরি শনিবার থেকে বৃহস্পতিবার সকাল ৯:০০ থেকে রাত ৮:০০ পর্যন্ত খোলা থাকে।',
};

const DRAFT = {
  key: `${TAG}-draft`,
  kind: 'admission',
  topic: 'scholarship',
  title_en: 'Scholarship for GPA 5 holders',
  title_bn: 'জিপিএ ৫ পাওয়াদের বৃত্তি',
  body_en: `${TAG} A draft scholarship of 100 percent for GPA 5 holders.`,
  body_bn: `${TAG} জিপিএ ৫ পাওয়াদের জন্য ১০০ শতাংশ বৃত্তির খসড়া।`,
};

const PERSON = {
  key: `${TAG}-person`,
  kind: 'directory',
  topic: 'find_teacher',
  title_en: 'Zubayerul Karimuddin',
  title_bn: 'জুবায়েরুল করিমউদ্দিন',
  body_en:
    'Zubayerul Karimuddin, Software Engineering\nDesignation: Lecturer\nEmail: zubayerul@metrouni.edu.bd',
  body_bn:
    'জুবায়েরুল করিমউদ্দিন, সফটওয়্যার ইঞ্জিনিয়ারিং\nপদবি: প্রভাষক\nইমেইল: zubayerul@metrouni.edu.bd',
};

// The two posts people ask for by short form, and the about row a full question finds
const VC = {
  key: `${TAG}-vc`,
  kind: 'directory',
  topic: 'find_office',
  title_en: 'Professor Dr. Qadirul Mollik',
  title_bn: 'অধ্যাপক ড. কাদিরুল মল্লিক',
  body_en: `Professor Dr. Qadirul Mollik, Office of the Vice Chancellor\nDesignation: Vice Chancellor\nEmail: ${TAG}-vc@metrouni.edu.bd`,
  body_bn: `অধ্যাপক ড. কাদিরুল মল্লিক, উপাচার্যের কার্যালয়\nপদবি: উপাচার্য\nইমেইল: ${TAG}-vc@metrouni.edu.bd`,
};

const PRO_VC = {
  key: `${TAG}-pro-vc`,
  kind: 'directory',
  topic: 'find_office',
  title_en: 'Professor Ishtiaqul Bari',
  title_bn: 'অধ্যাপক ইশতিয়াকুল বারী',
  body_en: `Professor Ishtiaqul Bari, Office of the Pro-Vice Chancellor\nDesignation: Pro-Vice Chancellor\nEmail: ${TAG}-pro-vc@metrouni.edu.bd`,
  body_bn: `অধ্যাপক ইশতিয়াকুল বারী, উপ-উপাচার্যের কার্যালয়\nপদবি: উপ-উপাচার্য\nইমেইল: ${TAG}-pro-vc@metrouni.edu.bd`,
};

const ABOUT_VC = {
  key: `${TAG}-about-vc`,
  kind: 'service',
  topic: 'about_university',
  title_en: 'Who is the Vice Chancellor of Metropolitan University',
  title_bn: 'মেট্রোপলিটন ইউনিভার্সিটির উপাচার্য কে',
  body_en:
    'Professor Dr. Qadirul Mollik is the Vice Chancellor of Metropolitan University, Sylhet. He joined on 1 December 2022.',
  body_bn:
    'অধ্যাপক ড. কাদিরুল মল্লিক মেট্রোপলিটন ইউনিভার্সিটি, সিলেটের উপাচার্য। তিনি ১ ডিসেম্বর ২০২২ তারিখে যোগ দেন।',
};

const BUS = {
  key: `${TAG}-bus`,
  kind: 'service',
  topic: 'bus_route',
  title_en: 'University buses and the transport office',
  title_bn: 'বিশ্ববিদ্যালয়ের বাস ও পরিবহন অফিস',
  body_en: 'For bus times, ask the transport office: transport@metrouni.edu.bd',
  body_bn: 'বাসের সময় জানতে পরিবহন অফিসে জিজ্ঞেস করুন: transport@metrouni.edu.bd',
  contact: 'transport@metrouni.edu.bd',
};

// Long enough to fold, with headings and lists, as the real rows are written (Batch 19d)
const TRANSCRIPT = {
  key: `${TAG}-transcript`,
  kind: 'service',
  topic: 'transcript',
  title_en: 'Transcript fee, delivery time and how to apply',
  title_bn: 'ট্রান্সক্রিপ্টের ফি, ডেলিভারির সময় ও আবেদনের নিয়ম',
  body_en: [
    'To get a Transcript, fill up the prescribed form and submit it to the Controller of Examination. The fee depends on the delivery you choose.',
    '',
    'Steps:',
    '• Download the prescribed form from the Controller of Examination page.',
    '• Fill it up and submit the completed form to the Controller of Examination.',
    '',
    'Fee and delivery time:',
    '• Normal delivery (Transcript): 7 working days, BDT 1,000',
    '• Urgent delivery (Transcript): 1 working day, BDT 1,500',
    '• Normal delivery (PPC & Transcript): 7 working days, BDT 2,000',
    '• Urgent delivery (PPC & Transcript): 1 working day, BDT 3,000',
  ].join('\n'),
  body_bn: [
    'ট্রান্সক্রিপ্ট পেতে নির্ধারিত ফরম পূরণ করে পরীক্ষা নিয়ন্ত্রকের কাছে জমা দিতে হবে। কোন ডেলিভারি নেবেন, তার ওপর ফি নির্ভর করে।',
    '',
    'ধাপসমূহ:',
    '• পরীক্ষা নিয়ন্ত্রকের পেজ থেকে নির্ধারিত ফরম ডাউনলোড করুন।',
    '• ফরমটি পূরণ করে পরীক্ষা নিয়ন্ত্রকের কাছে জমা দিন।',
    '',
    'ফি ও ডেলিভারির সময়:',
    '• সাধারণ ডেলিভারি (ট্রান্সক্রিপ্ট): ৭ কর্মদিবস, ১,০০০ টাকা',
    '• জরুরি ডেলিভারি (ট্রান্সক্রিপ্ট): ১ কর্মদিবস, ১,৫০০ টাকা',
    '• সাধারণ ডেলিভারি (PPC ও ট্রান্সক্রিপ্ট): ৭ কর্মদিবস, ২,০০০ টাকা',
    '• জরুরি ডেলিভারি (PPC ও ট্রান্সক্রিপ্ট): ১ কর্মদিবস, ৩,০০০ টাকা',
  ].join('\n'),
  contact: 'exam@metrouni.edu.bd, Ext: 116',
};

// Approved, with no vectors, so only teaching can bring it to a question (Batch 19c)
const GOWN = {
  key: `${TAG}-gown`,
  kind: 'service',
  topic: 'one_stop',
  title_en: `${TAG} Convocation gowns`,
  title_bn: `${TAG} সমাবর্তনের গাউন`,
  body_en:
    'Gowns are given out at the One Stop desk a week before convocation.',
  body_bn: 'সমাবর্তনের এক সপ্তাহ আগে ওয়ান স্টপ ডেস্ক থেকে গাউন দেওয়া হয়।',
};

const toBangla = (text: string) =>
  text.replace(/\d/g, (digit) => String.fromCharCode(0x09e6 + Number(digit)));

// Tomorrow in Dhaka as the calendar writes it, so the test holds at any hour, anywhere
const TOMORROW = dhakaToday(new Date(Date.now() + 86_400_000))
  .split('-')
  .reverse()
  .join('.');

// One line for tomorrow, and a term in 2031 that no real notice mentions
const CALENDAR = {
  key: `${TAG}-calendar`,
  kind: 'service',
  topic: 'academic_calendar',
  title_en: 'Test calendar',
  title_bn: 'পরীক্ষামূলক ক্যালেন্ডার',
  body_en: [
    'Test calendar:',
    `• ${TOMORROW}: ${TAG} Foundation Day holiday`,
    `• 10.03.2031 (Monday): ${TAG} first day`,
    `• 20.03.2031 (Thursday): ${TAG} last day`,
    '• Weekly holidays: Friday and Saturday',
  ].join('\n'),
  body_bn: [
    'পরীক্ষামূলক ক্যালেন্ডার:',
    `• ${toBangla(TOMORROW)}: ${TAG} প্রতিষ্ঠা দিবসের ছুটি`,
    `• ${toBangla('10.03.2031')} (সোমবার): ${TAG} প্রথম দিন`,
    `• ${toBangla('20.03.2031')} (বৃহস্পতিবার): ${TAG} শেষ দিন`,
    '• সাপ্তাহিক ছুটি: শুক্রবার ও শনিবার',
  ].join('\n'),
};

async function vector(title: string, body: string) {
  const response = await fetch(`${MODEL_URL}/embed`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: `${title}\n${body}`, kind: 'passage' }),
  });

  const { vector: values } = await response.json();

  return JSON.stringify(values);
}

// The same vectors the loader writes, so search meets these rows as it meets real ones
async function withVectors<
  T extends typeof FEES | typeof DRAFT | typeof CALENDAR,
>(row: T) {
  return {
    ...row,
    source_url: SOURCE,
    embedding_en: await vector(row.title_en, row.body_en),
    embedding_bn: await vector(row.title_bn, row.body_bn),
  };
}

// The log tables have no delete grant and votes no read grant, on purpose, so tests
// reach them as postgres
function psql(sql: string) {
  return execFileSync('docker', [
    'exec',
    'supabase_db_ask-mu',
    'psql',
    '-U',
    'postgres',
    '-q',
    '-t',
    '-A',
    '-c',
    sql,
  ])
    .toString()
    .trim();
}

function clearLogs() {
  psql(`delete from public.chat_unanswered
      where message like '%${TAG}%' or message = '${BELOW_THRESHOLD}';
    delete from public.chat_reports where content_key like '${TAG}%';
    delete from public.chat_questions
      where message like '%${TAG}%' or message = '${BELOW_THRESHOLD}';
    delete from public.chat_votes where content_key like '${TAG}%';`);
}

const unanswered = async (marker: string) => {
  const { data } = await admin
    .from('chat_unanswered')
    .select('*')
    .like('message', `%${marker}%`);

  return data ?? [];
};

const logged = async (marker: string) => {
  const { data } = await admin
    .from('chat_questions')
    .select('*')
    .like('message', `%${marker}%`);

  return data ?? [];
};

let address = 0;

// A fresh address each time, so the limit of one test or run never reaches another
async function useFreshAddress(page: Page) {
  address += 1;

  await page.setExtraHTTPHeaders({
    'x-forwarded-for': `198.51.${Date.now() % 250}.${address}`,
  });
}

async function openChat(page: Page) {
  await useFreshAddress(page);
  await page.goto('/chat');
}

// The send button wakes only once React runs, and typing before that is lost
async function type(page: Page, text: string) {
  await expect(async () => {
    await page.getByTestId('chat-input').fill(text);
    await expect(page.getByTestId('chat-send')).toBeEnabled({ timeout: 500 });
  }).toPass();
}

async function ask(page: Page, text: string): Promise<Locator> {
  const replies = page.getByTestId('chat-reply');
  const before = await replies.count();

  await type(page, text);
  await page.getByTestId('chat-input').press('Enter');
  await expect(replies).toHaveCount(before + 1);

  return replies.last();
}

const BANGLA_SCRIPT = /\p{Script=Bengali}/u;

// Scores 0.555 against the fee row. A tag inside it would move the score, so it has none.
// Batch 15's embedder lifted "mess er khoroch koto" from 0.55 to 0.63, over the threshold.
const BELOW_THRESHOLD = 'hostel er khoroch koto';

test.describe('Ask MU chat', () => {
  // The rows meet the real model service, and CI installs no trained models
  test.skip(Boolean(process.env.CI), 'Needs the model service');
  test.skip(Boolean(process.env.MODEL_DOWN), 'For a running model service');

  // One at a time: the tests share approved rows and read the same logs
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const { data: users } = await admin.auth.admin.listUsers();
    const approval = { owner: users.users[0]!.id, last_reviewed_at: REVIEWED };

    const rows = [
      { ...(await withVectors(FEES)), ...approval },
      { ...(await withVectors(LIBRARY)), ...approval },
      { ...(await withVectors(PERSON)), ...approval },
      { ...(await withVectors(VC)), ...approval },
      { ...(await withVectors(PRO_VC)), ...approval },
      { ...(await withVectors(ABOUT_VC)), ...approval },
      { ...(await withVectors(BUS)), ...approval },
      { ...(await withVectors(CALENDAR)), ...approval },
      { ...(await withVectors(TRANSCRIPT)), ...approval },
      await withVectors(DRAFT),
    ];

    // The rows differ in their columns, and a column one leaves out must keep its default
    const { error } = await admin
      .from('content')
      .insert(rows, { defaultToNull: false });

    if (error) {
      throw new Error(error.message);
    }
  });

  test.afterAll(async () => {
    await admin.from('content').delete().like('key', `${TAG}%`);
    clearLogs();
  });

  test('a guest opens chat at the root and starts from an example', async ({
    page,
  }) => {
    await useFreshAddress(page);
    await page.goto('/');
    await page.waitForURL('**/chat');

    await expect(page.locator('h1')).toHaveText('What would you like to know?');
    await expect(page.getByTestId('chat-example')).toHaveCount(6);

    await expect(async () => {
      await page.getByTestId('chat-example').first().click();
      await expect(page.getByTestId('chat-person')).toBeVisible({
        timeout: 1000,
      });
    }).toPass();

    await expect(page.getByTestId('chat-reply')).toHaveCount(1);
  });

  test('each language style gets its answer, with source and date', async ({
    page,
  }) => {
    await openChat(page);

    await test.step('English', async () => {
      const reply = await ask(page, 'What are the undergraduate tuition fees?');
      const answer = reply.getByTestId('chat-answer-text');

      await expect(reply).toHaveAttribute('data-language', 'english');
      await expect(reply.getByTestId('chat-source')).toHaveAttribute(
        'href',
        SOURCE,
      );
      await expect(reply.getByTestId('chat-reviewed')).toHaveText(
        'Last reviewed 15 March 2026',
      );

      // innerText keeps the breaks only if they really show on the screen
      expect(await answer.innerText()).toBe(FEES.body_en);

      await expect(reply.getByTestId('chat-answer-contact')).toContainText(
        FEES.contact,
      );
    });

    await test.step('Bangla', async () => {
      const reply = await ask(page, 'স্নাতক টিউশন ফি কত?');

      await expect(reply).toHaveAttribute('data-language', 'bangla');
      expect(await reply.getByTestId('chat-answer-text').innerText()).toBe(
        FEES.body_bn,
      );
      await expect(reply.getByTestId('chat-source')).toHaveText('মূল পেজ');
      await expect(reply.getByTestId('chat-reviewed')).toContainText('১৫ মার্চ');
    });

    await test.step('Banglish keeps every figure exact', async () => {
      const reply = await ask(page, 'undergraduate tuition fee koto?');
      const text = await reply.getByTestId('chat-answer-text').innerText();

      await expect(reply).toHaveAttribute('data-language', 'banglish');
      expect(text).not.toMatch(BANGLA_SCRIPT);
      expect(text).toContain('3,250');
      expect(text).toContain('15,500');
      expect(text.split('\n')).toHaveLength(3);
      await expect(reply.getByTestId('chat-source')).toHaveAttribute(
        'href',
        SOURCE,
      );
      await expect(reply.getByTestId('chat-reviewed')).toContainText(
        '15 March 2026',
      );
    });

    await expect(page.getByTestId('chat-live')).toContainText('3,250');
  });

  test('greetings and thanks are fixed replies in the same style', async ({
    page,
  }) => {
    await openChat(page);

    await expect(await ask(page, 'hi')).toContainText('Hello! I’m Ask MU');
    await expect(await ask(page, 'ধন্যবাদ')).toContainText('আপনাকেও ধন্যবাদ');
    await expect(await ask(page, 'dhonnobad')).toContainText(
      'Apnakeo dhonnobad',
    );
    await expect(await ask(page, 'tumi ke?')).toContainText('Ami Ask MU');
  });

  test('the introduction names who built Ask MU and who supervised it, with a link', async ({
    page,
  }) => {
    await openChat(page);

    for (const [question, builder, supervisor] of [
      ['who made you?', 'MD Rifat Hossain', 'Bushra Azmat Hussain'],
      ['তোমাকে কে বানিয়েছে?', 'মো. রিফাত হোসেন', 'বুশরা আজমত হোসেন'],
      // The model sends this one to the Directory; the word rule brings it here
      ['developer ke?', 'MD Rifat Hossain', 'Bushra Azmat Hussain'],
    ] as const) {
      const reply = await ask(page, question);

      await expect(reply.getByTestId('chat-text')).toContainText(builder);
      await expect(reply.getByTestId('chat-text')).toContainText(supervisor);
      await expect(
        reply.getByTestId('chat-link').getByRole('link'),
      ).toHaveAttribute('href', 'https://github.com/smrifat1411');
    }
  });

  test('a low-confidence message gives a contact and logs no identity', async ({
    page,
  }) => {
    await openChat(page);

    const declined = `${TAG}decline`;
    const unsure = `${TAG}unsure`;

    await test.step('out of scope is declined and not logged', async () => {
      const reply = await ask(
        page,
        `what is the capital of france ${declined}`,
      );

      await expect(reply).toContainText('Sorry, I can only help');
    });

    await test.step('unsure says so and shows a way to ask', async () => {
      const reply = await ask(
        page,
        `${unsure} vbnm 2023-1-60-045 ফোন ০১৭১২ ৩৪৫৬৭৮ a.b@gmail.com`,
      );

      // Bangla digits make it Bangla script, so the reply is in Bangla. A student ID
      // scores about 0.51 for exam_seat, on the question model's line (0.51 since
      // Batch 15), so this lands on "not sure" or "not yet". Both log it, masked.
      await expect(reply).toContainText(/নিশ্চিত নই|এখনো আমার কাছে নেই/);
      await expect(
        reply
          .getByTestId('chat-contact')
          .or(reply.locator(`a[href="${UNIVERSITY_CONTACT}"]`)),
      ).toBeVisible();
    });

    await expect.poll(() => unanswered(unsure)).toHaveLength(1);

    const [row] = await unanswered(unsure);

    expect(['low_confidence', 'no_content']).toContain(row.reason);
    expect(row.message).toBe(`${unsure} vbnm [number] ফোন [number] [email]`);
    expect(Object.keys(row).sort()).toEqual(
      [
        'assigned_topic',
        'created_at',
        'id',
        'language',
        'message',
        'reason',
        'status',
        'topic',
      ].sort(),
    );

    // Every question is kept 90 days in the log too, masked, with no one's group (Batch 19c)
    await expect.poll(() => logged(unsure)).toHaveLength(1);

    const [entry] = await logged(unsure);

    expect(entry.message).toBe(row.message);
    expect(['unsure', 'not_yet']).toContain(entry.outcome);
    expect(Object.keys(entry).sort()).toEqual(
      [
        'content_key',
        'created_at',
        'id',
        'language',
        'message',
        'outcome',
        'topic',
      ].sort(),
    );

    // The later message is saved by now, so the earlier one would be too
    expect(await unanswered(declined)).toHaveLength(0);
  });

  test('a draft row is never used, until a person approves it', async ({
    page,
  }) => {
    await openChat(page);

    const question = `Is there a scholarship for GPA 5 holders? ${TAG}`;
    const reply = await ask(page, question);

    await expect(reply.getByTestId('chat-answer')).toHaveCount(0);
    await expect(reply).toContainText('not sure');
    await expect(reply).not.toContainText('100 percent');

    // The same question reaches the row once approved, so the miss above was the draft
    const { data: users } = await admin.auth.admin.listUsers();

    await admin
      .from('content')
      .update({ owner: users.users[0]!.id, last_reviewed_at: REVIEWED })
      .eq('key', DRAFT.key);

    await expect(
      (await ask(page, question)).getByTestId('chat-answer'),
    ).toContainText('100 percent');
  });

  test('an answer below the threshold falls back to the topic contact', async ({
    page,
  }) => {
    await openChat(page);

    const reply = await ask(page, BELOW_THRESHOLD);

    await expect(reply.getByTestId('chat-answer')).toHaveCount(0);
    await expect(reply).toHaveAttribute('data-language', 'banglish');
    await expect(reply.getByTestId('chat-contact')).toHaveText(FEES.contact);

    // 0.55 is under the 0.60 answer threshold and over the 0.54 floor, so the row is
    // offered closed, as a suggestion, not given as the answer
    await expect(reply.getByTestId('chat-related-row')).toHaveCount(1);

    await expect.poll(() => unanswered(BELOW_THRESHOLD)).toHaveLength(1);

    const [row] = await unanswered(BELOW_THRESHOLD);

    expect(row).toMatchObject({
      reason: 'no_match',
      topic: 'fees',
      language: 'banglish',
    });
  });

  test('a row as close as the answer is offered closed under it, and a far one is not', async ({
    page,
  }) => {
    // Scores 0.92 against 0.96 for the answer: inside the 0.05 margin. A graduate row is
    // 0.052 away at full precision, so it only passed on the Mac's old int8 rounding
    const close = {
      ...FEES,
      key: `${TAG}-fees-close`,
      title_en: 'Tuition fees',
      title_bn: 'টিউশন ফি',
      body_en:
        'Tuition fees at Metropolitan University.\nTuition fee per credit: Tk 4,750\nAdmission fee: Tk 15,500',
      body_bn:
        'মেট্রোপলিটন ইউনিভার্সিটির টিউশন ফি।\nপ্রতি ক্রেডিটের টিউশন ফি: ৪,৭৫০ টাকা\nভর্তি ফি: ১৫,৫০০ টাকা',
      contact: null,
    };

    const far = {
      ...close,
      key: `${TAG}-fees-far`,
      // Scores 0.85 against 0.96 for the answer: above the threshold, outside the margin
      title_en: 'How to pay fees',
      title_bn: 'ফি দেওয়ার নিয়ম',
      body_en:
        'Fees can be paid at the bank counter or through mobile banking.',
      body_bn: 'ব্যাংক কাউন্টারে বা মোবাইল ব্যাংকিংয়ে ফি দেওয়া যায়।',
    };

    const approval = await admin.auth.admin.listUsers().then(({ data }) => ({
      owner: data.users[0]!.id,
      last_reviewed_at: REVIEWED,
    }));

    const { error } = await admin.from('content').insert(
      [
        { ...(await withVectors(close)), ...approval },
        { ...(await withVectors(far)), ...approval },
      ],
      { defaultToNull: false },
    );

    expect(error).toBeNull();

    try {
      await openChat(page);

      const reply = await ask(page, 'What are the undergraduate tuition fees?');

      await expect(reply.getByTestId('chat-answer').first()).toContainText(
        'Tk 3,250',
      );

      const related = reply.getByTestId('chat-related-row');

      await expect(related).toHaveCount(1);
      await expect(related).toHaveText(close.title_en);
      await expect(page.getByText('Tk 4,750')).toBeHidden();

      // The row is already in hand, so it opens as its own reply
      await related.click();

      await expect(page.getByTestId('chat-person').last()).toHaveText(
        close.title_en,
      );
      await expect(
        page.getByTestId('chat-reply').last().getByTestId('chat-answer'),
      ).toContainText('Tk 4,750');
    } finally {
      await admin.from('content').delete().in('key', [close.key, far.key]);
    }
  });

  test('of two close rows, the level the question names goes first, else undergraduate', async ({
    page,
  }) => {
    // Worded so search alone puts graduate first for the Bangla question (0.821 against
    // 0.794) and undergraduate first for the MBA one (0.860 against 0.828), as live
    const undergraduate = {
      key: `${TAG}-eligibility-undergraduate`,
      kind: 'admission',
      topic: 'eligibility',
      title_en: 'Requirements for undergraduate admission',
      title_bn: 'স্নাতক ভর্তি: এসএসসি ও এইচএসসির ফল',
      body_en:
        'To be admitted to an undergraduate programme at Metropolitan University, you need SSC and HSC with a GPA of at least 2.50 in each.',
      body_bn:
        'মেট্রোপলিটন ইউনিভার্সিটির স্নাতক প্রোগ্রামে ভর্তির জন্য এসএসসি ও এইচএসসিতে আলাদাভাবে অন্তত জিপিএ ২.৫০ লাগবে।',
    };

    const graduate = {
      ...undergraduate,
      key: `${TAG}-eligibility-graduate`,
      title_en: 'Admission requirements for graduate programmes',
      title_bn: 'ভর্তির যোগ্যতা: স্নাতকোত্তর প্রোগ্রাম',
      body_en:
        'Graduate admission eligibility at Metropolitan University: a four-year bachelor degree with a CGPA of at least 2.50.',
      body_bn:
        'মেট্রোপলিটন ইউনিভার্সিটিতে স্নাতকোত্তর ভর্তির যোগ্যতা: চার বছরের স্নাতক ডিগ্রি, সিজিপিএ অন্তত ২.৫০।',
    };

    const approval = await admin.auth.admin.listUsers().then(({ data }) => ({
      owner: data.users[0]!.id,
      last_reviewed_at: REVIEWED,
    }));

    const { error } = await admin.from('content').insert(
      [
        { ...(await withVectors(undergraduate)), ...approval },
        { ...(await withVectors(graduate)), ...approval },
      ],
      { defaultToNull: false },
    );

    expect(error).toBeNull();

    try {
      await openChat(page);

      for (const [question, first, second] of [
        ['ভর্তির যোগ্যতা কী?', undergraduate.title_bn, graduate.title_bn],
        [
          'mba admission requirements',
          graduate.title_en,
          undergraduate.title_en,
        ],
      ] as const) {
        const reply = await ask(page, question);

        await expect(reply.getByTestId('chat-answer')).toHaveCount(1);
        await expect(reply.getByTestId('chat-answer')).toContainText(first);
        await expect(reply.getByTestId('chat-related-row')).toHaveText([
          second,
        ]);
      }
    } finally {
      await admin
        .from('content')
        .delete()
        .in('key', [undergraduate.key, graduate.key]);
    }
  });

  test('a person asking for their own result is told it is personal, with the exams office', async ({
    page,
  }) => {
    // The real row, approved for this test and put back after
    const { data: before } = await admin
      .from('content')
      .select('*')
      .eq('key', 'contact-exam')
      .maybeSingle();

    const exam = {
      key: 'contact-exam',
      kind: 'directory',
      topic: 'find_office',
      title_en: 'Controller of Examinations contact',
      title_bn: 'পরীক্ষা নিয়ন্ত্রকের যোগাযোগ',
      body_en:
        'Office of the Controller of Examinations\nEmail: exam@metrouni.edu.bd',
      body_bn: 'পরীক্ষা নিয়ন্ত্রকের দপ্তর\nইমেইল: exam@metrouni.edu.bd',
      contact: 'exam@metrouni.edu.bd, Ext: 116',
    };

    const approval = await admin.auth.admin.listUsers().then(({ data }) => ({
      owner: data.users[0]!.id,
      last_reviewed_at: REVIEWED,
    }));

    const { error } = before
      ? await admin.from('content').update(approval).eq('key', exam.key)
      : await admin
          .from('content')
          .insert({ ...(await withVectors(exam)), ...approval });

    expect(error).toBeNull();

    try {
      await openChat(page);

      for (const [question, opening] of [
        // The live question, which the language model reads as Banglish, as it did live
        ['Current cgpa', 'Apnar nijer result ba CGPA'],
        ['What is my CGPA?', 'I can’t see your own results or CGPA'],
        ['আমার সিজিপিএ কত?', 'আপনার নিজের রেজাল্ট বা সিজিপিএ'],
      ] as const) {
        const reply = await ask(page, question);

        await expect(reply.getByTestId('chat-text')).toContainText(opening);
        await expect(reply.getByTestId('chat-answer')).toContainText(
          'exam@metrouni.edu.bd',
        );
        await expect(
          reply.getByTestId('chat-link').getByRole('link'),
        ).toHaveAttribute('href', /\/directory$/);
        await expect(reply.getByTestId('chat-next-question')).toHaveCount(0);
      }

      // A result stated to ask about a rule still goes to search
      const rule = await ask(page, 'my gpa is 4.5, waiver koto?');

      await expect(rule).not.toContainText('I can’t see your own results');
    } finally {
      await (before
        ? admin
            .from('content')
            .update({
              owner: before.owner,
              last_reviewed_at: before.last_reviewed_at,
            })
            .eq('key', exam.key)
        : admin.from('content').delete().eq('key', exam.key));
    }
  });

  test('the lines that answer it come first, and the whole answer is one tap away', async ({
    page,
  }) => {
    await openChat(page);

    const reply = await ask(page, 'What is the urgent transcript fee?');
    const lines = reply.getByTestId('chat-answer-lines');
    const full = reply.getByTestId('chat-full-answer');

    await expect(reply.getByTestId('chat-lead')).toHaveText(
      'Here’s what I found:',
    );
    await expect(lines).toContainText('Fee and delivery time:');
    await expect(lines).toContainText('1 working day, BDT 1,500');
    await expect(lines).toContainText('1 working day, BDT 3,000');
    await expect(lines).not.toContainText('BDT 1,000');
    await expect(full).toContainText('6 more lines');
    await expect(full.getByTestId('chat-answer-text')).toBeHidden();

    await full.getByText('Full answer').click();

    // Every line, as written, with the two shown first marked where they sit
    const text = full.getByTestId('chat-answer-text');

    await expect(text).toBeVisible();
    expect(await text.innerText()).toBe(TRANSCRIPT.body_en);
    await expect(text.locator('mark')).toHaveCount(2);

    // A short answer has nothing to fold
    const fees = await ask(page, 'What are the undergraduate tuition fees?');

    await expect(fees.getByTestId('chat-full-answer')).toHaveCount(0);
    expect(await fees.getByTestId('chat-answer-text').innerText()).toBe(
      FEES.body_en,
    );
  });

  test('a follow-on is answered from the answer before it, in each style', async ({
    page,
  }) => {
    await openChat(page);

    await test.step('Banglish', async () => {
      const first = await ask(page, 'transcript fee koto?');

      await expect(first.getByTestId('chat-answer')).toContainText('1,500');

      const reply = await ask(page, 'urgent hole?');
      const lines = reply.getByTestId('chat-answer-lines');

      await expect(reply).toHaveAttribute('data-language', 'banglish');
      await expect(reply.getByTestId('chat-lead')).toHaveText(
        '“transcript fee koto?” er sutro dhore:',
      );
      await expect(lines).toContainText('1,500');
      await expect(lines).toContainText('3,000');
      await expect(lines).not.toContainText('2,000');
    });

    await test.step('one more follow-on keeps the question that found it', async () => {
      const reply = await ask(page, 'normal hole?');

      await expect(reply.getByTestId('chat-lead')).toHaveText(
        '“transcript fee koto?” er sutro dhore:',
      );
      await expect(reply.getByTestId('chat-answer-lines')).toContainText(
        '1,000',
      );
    });

    await test.step('a new question is not a follow-on', async () => {
      const reply = await ask(page, 'What is the hostel fee?');

      await expect(reply.getByTestId('chat-lead')).not.toContainText(
        'Following',
      );
      await expect(reply.getByTestId('chat-answer')).not.toContainText('1,500');
    });

    await test.step('Bangla', async () => {
      await ask(page, 'ট্রান্সক্রিপ্টের ফি কত?');

      const reply = await ask(page, 'জরুরি হলে?');

      await expect(reply.getByTestId('chat-lead')).toHaveText(
        '“ট্রান্সক্রিপ্টের ফি কত?”-এর সূত্র ধরে:',
      );
      await expect(reply.getByTestId('chat-answer-lines')).toContainText(
        '১,৫০০ টাকা',
      );
      await expect(reply.getByTestId('chat-full-answer')).toContainText(
        'আরও ৬ লাইন',
      );
    });

    await test.step('English, and nothing follows on after a reply with no answer', async () => {
      await ask(page, 'What is the transcript fee?');

      const reply = await ask(page, 'And the urgent one?');

      await expect(reply.getByTestId('chat-lead')).toHaveText(
        'Following on from “What is the transcript fee?”:',
      );

      await ask(page, BELOW_THRESHOLD);

      const after = await ask(page, 'urgent?');

      await expect(after.getByTestId('chat-answer-lines')).toHaveCount(0);
    });
  });

  test('a row flagged as changed answers with the warning', async ({
    page,
  }) => {
    await openChat(page);

    const reply = await ask(page, 'What are the library opening hours?');
    const warning = reply.getByTestId('chat-warning');

    await expect(reply.getByTestId('chat-answer-text')).toHaveText(
      LIBRARY.body_en,
    );
    await expect(warning).toContainText('may be out of date');
    await expect(warning.getByRole('link')).toHaveAttribute('href', SOURCE);

    const bangla = await ask(page, 'লাইব্রেরি কখন খোলা থাকে?');

    await expect(bangla.getByTestId('chat-warning')).toContainText(
      'পুরনো হতে পারে',
    );
  });

  test('the directory finds a person, and says so when it cannot', async ({
    page,
  }) => {
    await openChat(page);

    const found = await ask(page, 'Zubayerul Karimuddin sir er email koto?');

    // A Banglish message gets the card as written, because a name is never converted
    await expect(found).toHaveAttribute('data-language', 'banglish');
    expect(await found.getByTestId('chat-answer-text').innerText()).toBe(
      PERSON.body_en,
    );

    const marker = `${TAG}sir`;
    const missing = await ask(page, `${marker} sir er email koto?`);

    await expect(missing.getByTestId('chat-answer')).toHaveCount(0);
    await expect(
      missing.getByRole('link', { name: 'Directory' }),
    ).toHaveAttribute('href', '/directory');

    await expect.poll(() => unanswered(marker)).toHaveLength(1);
  });

  // Live on 2026-11-13: "who is vc?" was not sure, and ভিসি was read as ভিসা (visa)
  test('a post is found by its short form and its words, in English and Bangla', async ({
    page,
  }) => {
    await openChat(page);

    for (const question of [
      'who is vc?',
      'vc ke?',
      'who is the vice chancellor?',
      'ভিসি কে?',
      'উপাচার্য কে?',
    ]) {
      const reply = await ask(page, question);

      await expect(reply.getByTestId('chat-answer')).toHaveCount(1);
      await expect(reply.getByTestId('chat-answer-text')).toContainText(
        `${TAG}-vc@`,
      );
    }

    // The longer post is another person, and the shorter one stays out
    const pro = await ask(page, 'pro vc ke?');

    await expect(pro.getByTestId('chat-answer')).toHaveCount(1);
    await expect(pro.getByTestId('chat-answer-text')).toContainText(
      `${TAG}-pro-vc@`,
    );

    // A full question goes to the about row, as it did before the short forms
    const about = await ask(page, 'Who is the Vice Chancellor of MU?');

    await expect(about.getByTestId('chat-answer').first()).toContainText(
      ABOUT_VC.body_en,
    );
  });

  test('a count question gets a count, not a card for a similar name', async ({
    page,
  }) => {
    await openChat(page);

    // "many" once found Manni's card
    const english = await ask(page, 'teacher how many?');

    await expect(english).toContainText(/The Directory lists \d+ teachers\./);
    await expect(english.getByTestId('chat-answer')).toHaveCount(0);

    // The full list opens as its own page, with Chat still marked and a way back
    const all = english.getByRole('link', { name: /See all \d+ teachers/ });

    await expect(all).toHaveAttribute('href', '/directory');
    await all.click();
    await page.waitForURL('**/directory');
    await expect(page.getByTestId('nav-chat')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('link', { name: 'Back' }).click();
    await page.waitForURL('**/chat');

    await expect(await ask(page, 'kotojon teacher ache total?')).toContainText(
      /Directory-te mot \d+ jon teacher-er tottho ache\./,
    );
  });

  test('an answer offers two questions to ask next, in its style, one tap each', async ({
    page,
  }) => {
    await openChat(page);

    const next = page.getByTestId('chat-next-question');

    await ask(page, 'What are the undergraduate tuition fees?');
    await expect(next).toHaveText([
      'Merit scholarships?',
      'How do I apply for admission?',
    ]);

    await ask(page, 'স্নাতক টিউশন ফি কত?');
    await expect(next.first()).toHaveText('মেধা বৃত্তি কত?');

    const replies = page.getByTestId('chat-reply');
    const before = await replies.count();

    await next.first().click();
    await expect(page.getByTestId('chat-person').last()).toHaveText(
      'মেধা বৃত্তি কত?',
    );
    await expect(replies).toHaveCount(before + 1);
  });

  test('an answer opens the page that lists every row of its kind', async ({
    page,
  }) => {
    await openChat(page);

    const reply = await ask(page, 'What are the undergraduate tuition fees?');

    await reply.getByTestId('chat-open-page').click();
    await page.waitForURL('**/admission');
    await expect(page.locator('main h1')).toBeVisible();
  });

  test('notices come from the Hub with links and dates', async ({ page }) => {
    await openChat(page);

    const latest = await ask(page, 'latest notice dekhao');
    const notices = latest.getByTestId('chat-notice');

    await expect(notices).toHaveCount(3);
    await expect(notices.first()).toHaveAttribute(
      'href',
      /^\/notices\/[0-9a-f-]+$/,
    );
    await expect(notices.first()).toContainText(/\d{4}/);

    const search = await ask(page, 'find the notice about holiday');

    await expect(search).toContainText('These notices match');
    await expect(search.getByTestId('chat-notice').first()).toContainText(
      /holiday|vacation|closed/i,
    );
  });

  test('a routine question shows the newest class routines', async ({
    page,
  }) => {
    await openChat(page);

    const reply = await ask(page, 'ajker routine dao');

    await expect(reply.getByTestId('chat-text')).toHaveText(
      'Shobcheye notun class routine gulo. PDF dekhte ekta khulun:',
    );
    await expect(reply.getByTestId('chat-notice')).toHaveCount(3);
    await expect(reply.getByTestId('chat-notice').first()).toContainText(
      /routine/i,
    );
    await expect(
      reply.getByRole('link', { name: 'Shob routine' }),
    ).toHaveAttribute('href', '/notices?q=routine');

    // The network files this under exam_date; the word and the department still lead
    const cse = await ask(page, 'CSE routine');

    await expect(cse.getByTestId('chat-notice').first()).toContainText(/CSE/);
  });

  test('room and exam are not available yet', async ({ page }) => {
    await openChat(page);

    const marker = `${TAG}room`;
    const reply = await ask(page, `class room koi ${marker}`);

    await expect(reply).toContainText('ekhono amar kache nai');
    await expect(reply.getByRole('link', { name: 'Notice' })).toHaveAttribute(
      'href',
      '/notices',
    );

    await expect.poll(() => unanswered(marker)).toHaveLength(1);

    // An exam routine is an exam question, not a class routine
    const exam = await ask(page, 'exam routine dao');

    await expect(exam).toContainText('ekhono amar kache nai');
  });

  test('a bus question says what is missing and shows the transport office', async ({
    page,
  }) => {
    await openChat(page);

    const marker = `${TAG}bus`;
    const reply = await ask(page, `when is the next university bus ${marker}?`);

    await expect(reply.getByTestId('chat-text')).toHaveText(
      'I don’t have bus times or where a bus is now: the university has not published them. Here is what I have:',
    );
    await expect(reply.getByTestId('chat-answer')).toContainText(BUS.title_en);
    await expect(reply.getByTestId('chat-answer')).toContainText(BUS.contact);
    await expect(
      reply.getByRole('link', { name: 'All notices' }),
    ).toBeVisible();
    // The row holds the transport office, so no general contact repeats it
    await expect(
      reply.getByRole('link', { name: 'Contact the university' }),
    ).toHaveCount(0);

    // Still unanswered, so the admin sees people ask for it
    await expect.poll(() => unanswered(marker)).toHaveLength(1);
  });

  test('a day question quotes the calendar for that day, in Dhaka time', async ({
    page,
  }) => {
    await openChat(page);

    const text = async (question: string) =>
      (await ask(page, question)).getByTestId('chat-text');

    await test.step('English, tomorrow, with the row under it', async () => {
      const reply = await ask(page, 'is the university open tomorrow?');

      await expect(reply.getByTestId('chat-text')).toContainText('Tomorrow:');
      await expect(reply.getByTestId('chat-text')).toContainText(
        `• ${TOMORROW}: ${TAG} Foundation Day holiday`,
      );
      await expect(reply.getByTestId('chat-answer').first()).toBeVisible();
    });

    await test.step('Bangla quotes the Bangla line', async () => {
      const reply = await text('আগামীকাল কি বিশ্ববিদ্যালয় খোলা?');

      await expect(reply).toContainText('আগামীকাল:');
      await expect(reply).toContainText(`${TAG} প্রতিষ্ঠা দিবসের ছুটি`);
    });

    await test.step('Banglish, the question that once got only a contact', async () => {
      const reply = await text('kalke versity khula?');

      await expect(reply).toContainText('Kal:');
      await expect(reply).toContainText(`${TAG} Foundation Day holiday`);
    });

    await test.step('a Friday is a weekly holiday', async () => {
      await expect(
        await text('is the university open on 14 March 2031?'),
      ).toContainText('Weekly holidays: Friday and Saturday');
    });

    await test.step('a day the calendar covers and says nothing about', async () => {
      await expect(
        await text('is the university open on 12 March 2031?'),
      ).toContainText('list no holiday or closure for it');
    });

    await test.step('a day past the calendar says so', async () => {
      await expect(
        await text('is the university open on 3 June 2031?'),
      ).toContainText('does not reach that day yet');
    });
  });

  test('a mistyped question still finds its answer', async ({ page }) => {
    await openChat(page);

    const reply = await ask(page, 'What are the undergradute tuition fess?');

    await expect(reply.getByTestId('chat-answer-text')).toContainText('3,250');
  });

  test('Shift+Enter makes a new line and Enter sends', async ({ page }) => {
    await openChat(page);

    const input = page.getByTestId('chat-input');

    await type(page, 'hello');
    await input.press('Shift+Enter');
    await input.pressSequentially('there');

    await expect(input).toHaveValue('hello\nthere');
    await expect(page.getByTestId('chat-person')).toHaveCount(0);

    await input.press('Enter');

    await expect(page.getByTestId('chat-reply')).toHaveCount(1);
    await expect(input).toHaveValue('');
    expect(await page.getByTestId('chat-person').innerText()).toBe(
      'hello\nthere',
    );

    // History lives in the page and nowhere else
    await page.reload();
    await expect(page.getByTestId('chat-person')).toHaveCount(0);
  });

  test('a reply on its way shows as pending', async ({ page }) => {
    await openChat(page);

    await page.route('**/chat', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });

    await type(page, 'hi');
    await page.getByTestId('chat-input').press('Enter');

    await expect(page.getByTestId('chat-pending')).toBeVisible();
    await expect(page.getByTestId('chat-live')).toHaveText(
      'Ask MU is replying',
    );
    await expect(page.getByTestId('chat-reply')).toHaveCount(1);
    await expect(page.getByTestId('chat-pending')).toHaveCount(0);
  });

  test('a message over 500 characters is refused and kept', async ({
    page,
  }) => {
    await openChat(page);

    const count = page.getByTestId('chat-count');
    const long = `${TAG} ${'What are the tuition fees? '.repeat(20)}`.slice(
      0,
      501,
    );

    await type(page, long.slice(0, 500));
    await expect(count).toBeVisible();
    await expect(count).toHaveText('500 of 500 characters');

    const reply = await ask(page, long);

    await expect(reply).toContainText('within 500 characters');
    await expect(page.getByTestId('chat-input')).toHaveValue(long);
    expect(await unanswered(long.slice(0, 50))).toHaveLength(0);
  });

  test('the 31st message in a minute is refused', async ({ page }) => {
    await openChat(page);

    for (let sent = 1; sent <= 30; sent += 1) {
      await expect(await ask(page, 'hi')).toContainText('Hello! I’m Ask MU');
    }

    await expect(await ask(page, 'hi')).toContainText('too quickly');
  });

  test('IPv6 addresses in one /64 share a limit', async ({ page }) => {
    // A fresh /64 each run; the zeros are written three ways, all the same network
    const network = `2001:db8:${(Date.now() % 65_000).toString(16)}`;
    const forms = [`${network}:0::`, `${network}:0000:0:0:0:`, `${network}::`];

    await page.goto('/chat');

    for (let sent = 1; sent <= 30; sent += 1) {
      await page.setExtraHTTPHeaders({
        'x-forwarded-for': `${forms[sent % 3]}${sent.toString(16)}`,
      });
      await expect(await ask(page, 'hi')).toContainText('Hello! I’m Ask MU');
    }

    await page.setExtraHTTPHeaders({
      'x-forwarded-for': `${network}:0:ffff::1`,
    });
    await expect(await ask(page, 'hi')).toContainText('too quickly');
  });

  test('for a signed-in person the limit follows them, whatever the address', async ({
    page,
  }) => {
    // A new person each run, because a run has no way to clear the last one's count
    const account = new AccountsPageObject(page);
    const email = account.auth.createRandomEmail();

    await account.auth.bootstrapUser({ email, name: 'Tester' });
    await account.auth.loginAsUser({ email });
    await openChat(page);

    for (let sent = 1; sent <= 30; sent += 1) {
      await useFreshAddress(page);
      await expect(await ask(page, 'hi')).toContainText('Hello! I’m Ask MU');
    }

    await useFreshAddress(page);
    await expect(await ask(page, 'hi')).toContainText('too quickly');
  });

  test('Helpful? counts a yes, and a no keeps the question, masked, with why', async ({
    page,
  }) => {
    await openChat(page);

    const first = await ask(page, 'What are the undergraduate tuition fees?');

    await first.getByTestId('chat-helpful-yes').first().click();
    await expect(first.getByTestId('chat-helpful-done')).toHaveText('Thanks!');

    const second = await ask(
      page,
      'What are the undergraduate tuition fees? My ID is 2023-1-60-045',
    );

    await second.getByTestId('chat-helpful-no').first().click();

    const sheet = second.getByTestId('chat-not-helpful').first();

    await expect(sheet.getByTestId('chat-not-helpful-missed')).toBeChecked();
    await sheet.getByTestId('chat-not-helpful-wrong').check();
    await sheet
      .getByTestId('chat-not-helpful-note')
      .fill('the fee changed, write to a.b@gmail.com');
    await sheet.getByTestId('chat-not-helpful-send').click();
    await expect(second.getByTestId('chat-helpful-done')).toHaveText(
      'Sent. Thank you.',
    );

    const { data } = await admin
      .from('chat_reports')
      .select('*')
      .eq('content_key', FEES.key);

    expect(data).toHaveLength(1);
    expect(Object.keys(data![0]).sort()).toEqual(
      [
        'answer',
        'content_key',
        'created_at',
        'id',
        'message',
        'note',
        'reason',
        'status',
      ].sort(),
    );
    expect(data![0]).toMatchObject({
      message: 'What are the undergraduate tuition fees? My ID is [number]',
      reason: 'wrong',
      note: 'the fee changed, write to [email]',
    });
    expect(data![0].answer).toContain('Tuition fee per credit');

    // One yes and one no, with nothing else
    expect(
      psql(
        `select string_agg(helpful::text, ',' order by id) from public.chat_votes where content_key = '${FEES.key}'`,
      ),
    ).toBe('true,false');
  });

  test('an admin teaches a missed question its row, and one like it gets the row at once', async ({
    browser,
    page,
  }) => {
    // English, so the answer comes back in English and its title can be checked
    const question = `${TAG} where do I collect the convocation gown?`;
    const { data: users } = await admin.auth.admin.listUsers();
    const { error } = await admin.from('content').insert({
      ...GOWN,
      source_url: SOURCE,
      owner: users.users[0]!.id,
      last_reviewed_at: REVIEWED,
    });

    expect(error).toBeNull();

    const { data: missed } = await admin
      .from('chat_unanswered')
      .insert({ message: question, reason: 'no_match' })
      .select('id')
      .single();

    const boss = await (await browser.newContext()).newPage();
    const account = new AccountsPageObject(boss);
    const email = account.auth.createRandomEmail();
    const { user } = await account.auth.bootstrapUser({ email, name: 'Boss' });

    await AccountsPageObject.setProfile(user.id, {
      role: 'admin',
      status: 'approved',
    });
    await account.auth.loginAsUser({ email });

    await test.step('the admin teaches it from To do', async () => {
      await boss.goto('/home/admin/questions');

      const item = boss
        .getByTestId('todo-unanswered')
        .filter({ hasText: question });

      await item.getByTestId('questions-teach').click();

      const sheet = boss.getByTestId('teach-sheet');

      await sheet.getByRole('searchbox').fill(TAG);
      await sheet
        .getByTestId('teach-row')
        .filter({ hasText: GOWN.title_en })
        .click();
      await sheet.getByTestId('teach-submit').click();
      await expect(item).toHaveCount(0);
    });

    await test.step('a question like it gets the row at once', async () => {
      await openChat(page);

      const reply = await ask(
        page,
        `${TAG} Where do I collect the convocation gown`,
      );

      await expect(reply.getByTestId('chat-answer').first()).toContainText(
        GOWN.title_en,
      );
    });

    await test.step('the log shows it answered, with its row', async () => {
      await boss.goto(`/home/admin/questions?tab=log&q=${TAG}`);

      const row = boss
        .getByTestId('questions-log-row')
        .filter({ hasText: `${TAG} Where do I collect the convocation gown` });

      await expect(row).toContainText('Answered');
      await expect(row).toContainText(GOWN.title_en);
    });

    await test.step('removing it undoes it', async () => {
      await boss.goto('/home/admin/questions?tab=taught');

      const taught = boss
        .getByTestId('taught-row')
        .filter({ hasText: question });

      await expect(taught).toContainText(GOWN.title_en);
      await taught.getByTestId('taught-remove').click();
      await expect(taught).toHaveCount(0);

      const { data } = await admin
        .from('chat_unanswered')
        .select('status')
        .eq('id', missed!.id)
        .single();

      expect(data?.status).toBe('open');

      const reply = await ask(
        page,
        `${TAG} Where do I collect the convocation gown`,
      );

      await expect(reply).not.toContainText(GOWN.title_en);
    });
  });
});

// Run once by hand: start the web app with MODEL_URL on a closed port, and set MODEL_DOWN
test.describe('Ask MU chat with the model service down', () => {
  test.skip(
    !process.env.MODEL_DOWN,
    'Needs the web app on a closed model port',
  );

  test.afterAll(clearLogs);

  test('a message still gets a reply, in its script, and is logged', async ({
    page,
  }) => {
    await openChat(page);

    const marker = `${TAG}down`;
    const reply = await ask(page, `${marker} ভর্তির ফি কত?`);

    await expect(reply).toHaveAttribute('data-language', 'bangla');
    await expect(reply).toContainText('এখন উত্তর দিতে পারছি না');

    for (const name of ['ভর্তি', 'সেবা', 'ডিরেক্টরি', 'নোটিশ']) {
      await expect(reply.getByRole('link', { name })).toBeVisible();
    }

    await expect.poll(() => unanswered(marker)).toHaveLength(1);

    const [row] = await unanswered(marker);

    expect(row.reason).toBe('service_down');

    const english = await ask(page, `${marker} what are the fees?`);

    await expect(english).toContainText('এখন উত্তর দিতে পারছি না');
  });
});
