/**
 * Two things a question says that the models do not settle, both found live after the
 * owner shared Ask MU on 2026-11-13.
 */

// A level the question names. "undergraduate" holds "graduate", so a letter before it
// does not count. ponytail: the site's own programme names; add one when a miss shows it.
const GRADUATE =
  /(?<![\p{L}\p{N}])(?:post[\s-]?graduate|graduate|masters?|master's|e?mba|m\.?\s?sc|m\.a\.?|ll\.?\s?m|m\.?\s?phil|ph\.?\s?d)(?![\p{L}\p{N}])|মাস্টার্স|স্নাতকোত্তর|এমবিএ|এলএলএম|এমএসসি|এম\.?\s?এ(?![\p{L}\p{M}])/iu;

const OTHER_LEVEL = {
  graduate: /(^|-)undergraduate(?=-|$)/,
  undergraduate: /(^|-)graduate(?=-|$)/,
};

/**
 * The search cannot tell the two levels apart: live, "ভর্তির যোগ্যতা কী?" put the graduate
 * row first, and "mba admission requirements" puts the undergraduate row first, each pair a
 * few hundredths apart. So among rows already close enough to show, the row of the level
 * the question names goes first, undergraduate when it names none, and its twin of the
 * other level stays beside it as related. Twins share a key but for the level.
 */
export function levelFirst<Row extends { key: string }>(
  text: string,
  rows: Row[],
): Row[] {
  const [best] = rows;

  if (!best) {
    return rows;
  }

  const level = GRADUATE.test(text) ? 'graduate' : 'undergraduate';
  const twinKey = best.key.replace(OTHER_LEVEL[level], `$1${level}`);
  const twin = rows.find((row) => row.key === twinKey && row !== best);

  return twin ? [twin, ...rows.filter((row) => row !== twin)] : rows;
}

// Both name a graduate level, or neither does (a taught question and a new one, Batch 19c)
export function sameLevel(a: string, b: string) {
  return GRADUATE.test(a) === GRADUATE.test(b);
}

// A person's own result, which only IT's official way with login may ever show (Batches
// 17 and 20). ponytail: "current cgpa requirement" reads as one too; narrow it when a miss shows it.
const OWN_RESULT =
  /(?<![\p{L}])(?:my|current|present|amar|amr)\s+(?:(?:semester|term|final)\s+)?(?:c?gpa|sgpa|results?|rezalt|grades?|marks?)(?![\p{L}])|(?:আমার|বর্তমান)\s+(?:সিজিপিএ|জিপিএ|রেজাল্ট|ফলাফল|গ্রেড)/iu;

// A number or SSC/HSC means the person states a result to ask about a rule ("my gpa is
// 4.5, waiver koto?"), which search answers
const STATED = /\p{Nd}|\b(?:ssc|hsc)\b|এসএসসি|এইচএসসি/iu;

export function asksOwnResult(text: string) {
  return OWN_RESULT.test(text) && !STATED.test(text);
}

// "developer ke?" went to the teacher directory. "who made you" and "tomake ke banaise"
// already reach the introduction. ponytail: "who is the IT office's developer" would too.
const BUILDER =
  /(?<![\p{L}])(?:developers?|builders?|creators?|makers?)(?![\p{L}])|ডেভেলপার|নির্মাতা/iu;
const WHO =
  /(?<![\p{L}])(?:who|whose|ke|kara?)(?![\p{L}])|(?<![\p{L}\p{M}])(?:কে|কারা?)(?![\p{L}\p{M}])/iu;

export function asksWhoBuilt(text: string) {
  return BUILDER.test(text) && WHO.test(text);
}
