import { expect, test } from '@playwright/test';

import {
  askedDay,
  covers,
  dhakaToday,
  mentions,
  namesWeeklyHolidays,
} from '../../../web/app/[locale]/(app)/chat/_lib/day';

// No browser: the day a question asks about, and the calendar lines that mention it.
// 2026-11-13 is a Friday.
const TODAY = '2026-11-13';

const HOLIDAYS = `Holidays and national days in the Academic Calendar for Autumn Term 2026:
• 20.10.2026 to 21.10.2026 (Tuesday to Wednesday): Holidays (Durga Puja)
• 16.12.2026 (Wednesday): Victory Day`;

const HOLIDAYS_BN = `অটাম টার্ম ২০২৬-এর ছুটি:
• ২০.১০.২০২৬ থেকে ২১.১০.২০২৬ (মঙ্গলবার থেকে বুধবার): ছুটি (দুর্গাপূজা)
• ১৬.১২.২০২৬ (বুধবার): বিজয় দিবস`;

const CLOSURE = `All classes remain closed from Sunday, 18 October 2026 to Thursday, 22 October 2026.
The offices remain open on Sunday, 18 October 2026 and Monday, 19 October 2026.`;

const WEEKLY = `Working hours from Sunday, 14 January 2024:
• Weekly holidays: Friday and Saturday
• Academic classes: 8.30 am to 5.30 pm`;

test.describe('The day a question asks about', () => {
  for (const [question, date, relative] of [
    ['is the university open tomorrow?', '2026-11-14', 'tomorrow'],
    ['kalke versity khula?', '2026-11-14', 'tomorrow'],
    ['আগামীকাল বিশ্ববিদ্যালয় খোলা?', '2026-11-14', 'tomorrow'],
    ['কালকে কি ক্লাস হবে?', '2026-11-14', 'tomorrow'],
    ['kal ki versity khola chilo', '2026-11-12', 'yesterday'],
    ['porshu chuti?', '2026-11-15', 'dayAfter'],
    ['aj class ase naki off', '2026-11-13', 'today'],
    ['shukrobare khola?', '2026-11-13', 'today'],
    ['is it open on sunday', '2026-11-15', null],
    ['is the university open on 16 December?', '2026-12-16', null],
    ['১৬ ডিসেম্বর কি ছুটি?', '2026-12-16', null],
    ['december 25 holiday?', '2026-12-25', null],
    ['open on 16/12?', '2026-12-16', null],
    ['jan 3 e khola?', '2027-01-03', null],
    ['class at 8.30 tomorrow', '2026-11-14', 'tomorrow'],
  ] as const) {
    test(question, () => {
      expect(askedDay(question, TODAY)).toEqual({ date, relative });
    });
  }

  test('no day, no answer: times, marks, words that hold a day name', () => {
    for (const question of [
      'what is the fee',
      '5 marks',
      'in December 2026',
      'কালচারাল ক্লাব',
      'class 9.10 e',
    ]) {
      expect(askedDay(question, TODAY), question).toBeNull();
    }
  });

  test('today is Dhaka’s today, not the server’s', () => {
    expect(dhakaToday(new Date('2026-11-13T17:59:00Z'))).toBe('2026-11-13');
    expect(dhakaToday(new Date('2026-11-13T18:00:00Z'))).toBe('2026-11-14');
  });
});

test.describe('The lines that mention a day', () => {
  test('a date, a range and Bangla digits', () => {
    expect(mentions(HOLIDAYS, '2026-12-16')).toEqual([
      '16.12.2026 (Wednesday): Victory Day',
    ]);
    expect(mentions(HOLIDAYS, '2026-10-21')).toHaveLength(1);
    expect(mentions(HOLIDAYS, '2026-10-22')).toEqual([]);
    expect(mentions(HOLIDAYS_BN, '2026-10-20')).toEqual([
      '২০.১০.২০২৬ থেকে ২১.১০.২০২৬ (মঙ্গলবার থেকে বুধবার): ছুটি (দুর্গাপূজা)',
    ]);
  });

  test('a range written in words, and a second line for the same day', () => {
    expect(mentions(CLOSURE, '2026-10-19')).toHaveLength(2);
    expect(mentions(CLOSURE, '2026-10-21')).toHaveLength(1);
    expect(mentions(CLOSURE, '2026-10-23')).toEqual([]);
  });

  test('weekly holidays by weekday', () => {
    expect(mentions(WEEKLY, '2026-11-13')).toEqual([
      'Weekly holidays: Friday and Saturday',
    ]);
    expect(mentions(WEEKLY, '2026-11-15')).toEqual([]);
  });

  test('only a weekly line with a weekday names the weekly holidays', () => {
    expect(namesWeeklyHolidays(WEEKLY)).toBe(true);
    expect(namesWeeklyHolidays(HOLIDAYS)).toBe(false);
    expect(namesWeeklyHolidays('সাপ্তাহিক ছুটি: শুক্রবার ও শনিবার')).toBe(true);
  });

  test('a calendar covers the days between its first and last date', () => {
    expect(covers(HOLIDAYS, '2026-11-20')).toBe(true);
    expect(covers(HOLIDAYS, '2027-01-05')).toBe(false);
  });
});
