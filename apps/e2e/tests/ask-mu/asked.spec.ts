import { expect, test } from '@playwright/test';

import {
  asksOwnResult,
  asksWhoBuilt,
  levelFirst,
} from '../../../web/app/[locale]/(app)/chat/_lib/asked';

// No browser: the two live misses of 2026-11-13 that the models do not settle
const rows = (...keys: string[]) => keys.map((key) => ({ key }));
const keys = (list: { key: string }[]) => list.map(({ key }) => key);

test('a question naming no level gets the undergraduate row first', () => {
  for (const text of [
    'ভর্তির যোগ্যতা কী?',
    'admission requirements?',
    'vortir joggota ki?',
  ]) {
    expect(
      keys(
        levelFirst(
          text,
          rows('eligibility-graduate', 'eligibility-undergraduate'),
        ),
      ),
    ).toEqual(['eligibility-undergraduate', 'eligibility-graduate']);
  }

  // The twin is found inside a key too
  expect(
    keys(
      levelFirst(
        'admission test kobe?',
        rows(
          'deadline-graduate-test',
          'steps-online-form',
          'deadline-undergraduate-test',
        ),
      ),
    ),
  ).toEqual([
    'deadline-undergraduate-test',
    'deadline-graduate-test',
    'steps-online-form',
  ]);
});

test('a question naming the graduate level gets the graduate row first', () => {
  for (const text of [
    'mba admission requirements',
    'masters e vorti hote ki lage',
    'Graduate admission eligibility?',
    'LL.M. eligibility',
    'M.Sc in MIS requirements',
    'স্নাতকোত্তর ভর্তির যোগ্যতা',
    'মাস্টার্সে ভর্তির যোগ্যতা',
    'এমবিএ ফি কত',
  ]) {
    for (const order of [
      rows('eligibility-undergraduate', 'eligibility-graduate'),
      rows('eligibility-graduate', 'eligibility-undergraduate'),
    ]) {
      expect(keys(levelFirst(text, order)), text).toEqual([
        'eligibility-graduate',
        'eligibility-undergraduate',
      ]);
    }
  }
});

test('rows with no twin among them stay as they are', () => {
  for (const list of [
    rows('eligibility-graduate', 'eligibility-short-course'),
    rows('steps-online-form'),
    [],
  ]) {
    expect(levelFirst('ভর্তির যোগ্যতা কী?', list)).toEqual(list);
  }
});

test('a person asking for their own result is told it is personal', () => {
  for (const text of [
    'Current cgpa',
    'what is my cgpa?',
    'my result',
    'how can I see my semester result',
    'amar cgpa koto?',
    'amr result dekhao',
    'আমার সিজিপিএ কত?',
    'আমার রেজাল্ট দেখাও',
    'বর্তমান সিজিপিএ',
  ]) {
    expect(asksOwnResult(text), text).toBe(true);
  }
});

test('results asked about a rule, or stated, still go to search', () => {
  for (const text of [
    'my gpa is 4.5, waiver koto?',
    'my hsc result is good, can I apply?',
    'amar gpa 5 scholarship pabo?',
    'আমার জিপিএ ৪.৫০, সিএসই তে ভর্তি হতে পারব?',
    'what is the minimum result to get into law',
    'cgpa below 2 probation',
    'when will the result be published?',
    'my resultant fee',
  ]) {
    expect(asksOwnResult(text), text).toBe(false);
  }
});

test('asking who built Ask MU reaches the introduction', () => {
  for (const text of [
    'developer ke?',
    'ask mu er developer ke',
    'who is the developer?',
    'Who are the creators of this app',
    'তোমার ডেভেলপার কে?',
    'এই অ্যাপের নির্মাতা কারা?',
  ]) {
    expect(asksWhoBuilt(text), text).toBe(true);
  }

  for (const text of [
    'developer aura',
    'software developer job ache?',
    'তোমাকে কে বানিয়েছে?',
    'who is vc?',
  ]) {
    expect(asksWhoBuilt(text), text).toBe(false);
  }
});
