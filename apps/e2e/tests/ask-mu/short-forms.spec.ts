import { expect, test } from '@playwright/test';

import { expandShortForms } from '../../../web/app/[locale]/(app)/chat/_lib/short-forms';

// No browser: the short forms the chat writes out before the models read a message
test('short forms are written out, in all three styles', () => {
  for (const [said, expanded] of [
    ['who is vc?', 'who is vice chancellor?'],
    ['Who is the VC of MU', 'Who is the vice chancellor of MU'],
    ['vc ke?', 'vice chancellor ke?'],
    ['V.C. er email', 'vice chancellor er email'],
    ['who is the pro vc?', 'who is the pro vice chancellor?'],
    ['pro-vc sir ke', 'pro vice chancellor sir ke'],
    ['ভিসি কে?', 'উপাচার্য কে?'],
    ['ভিসির নাম কী?', 'উপাচার্যের নাম কী?'],
    ['ভি.সি স্যারের ইমেইল', 'উপাচার্য স্যারের ইমেইল'],
    ['প্রো-ভিসি কে?', 'উপ-উপাচার্য কে?'],
    ['প্রো ভিসিকে কোথায় পাব', 'উপ-উপাচার্যকে কোথায় পাব'],
  ]) {
    expect(expandShortForms(said!)).toBe(expanded);
  }
});

test('words and addresses that hold the letters stay as typed', () => {
  for (const said of [
    'vc@metrouni.edu.bd',
    'what is a vcard',
    'dvc rule',
    'ভিসা লাগবে?',
    'ভিসিটর পাস',
  ]) {
    expect(expandShortForms(said)).toBe(said);
  }
});
