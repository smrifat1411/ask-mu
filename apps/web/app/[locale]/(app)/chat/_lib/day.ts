/**
 * The day a message asks about, worked out in Dhaka time, and the lines of a text that
 * mention that day (Batch 18). Nothing here decides whether a day is a holiday: the reply
 * quotes what the reviewed calendar and the notices say about it, so no guess slips in.
 * No imports, so the e2e suite checks it directly.
 */

export type Relative = 'today' | 'tomorrow' | 'dayAfter' | 'yesterday';

// `date` is YYYY-MM-DD in Dhaka; `relative` is null for a weekday or a date
export type AskedDay = { date: string; relative: Relative | null };

const DAY_MS = 86_400_000;

// Only the start of a word is checked against letters before it, because a Bangla word
// carries its ending (আজকের, কালকে), and a vowel sign is a mark, not a letter
const BEFORE = '(?<![\\p{L}\\p{M}\\p{N}])';
const AFTER = '(?![\\p{L}\\p{M}\\p{N}])';
const words = (forms: string) =>
  new RegExp(`${BEFORE}(?:${forms})${AFTER}`, 'u');

const RELATIVE: [Relative, RegExp][] = [
  [
    'dayAfter',
    words(
      'day after tomorrow|porshu|porsu|poroshu|porosu|porshudin|porsudin|পরশু(?:র|দিন)?',
    ),
  ],
  [
    'yesterday',
    words('yesterday|gotokal|gotokaal|gotokalke|গতকাল(?:কে|কের|ই)?'),
  ],
  [
    'today',
    words(
      "today|today's|todays|tonight|aj|aaj|ajk|ajke|aajke|ajker|aajker|ajkar|ajkei|আজ(?:কে|কের|ই|কেই)?",
    ),
  ],
  [
    'tomorrow',
    words(
      'tomorrow|tmrw|tmr|tomorow|tommorow|tommorrow|agamikal|agamikaal|agamikalke|agamikaler|আগামীকাল(?:কে|কের|ই)?',
    ),
  ],
];

// "kal" is yesterday or tomorrow, and only the verb tells them apart
const KAL = words(
  'kal|kalke|kalk|kalka|kaal|kaalke|kalker|kaler|kalkei|কাল(?:কে|কের|ই|কেই)?',
);
const PAST = words(
  'was|were|did|chilo|cilo|chhilo|silo|hoyechilo|hoisilo|ছিল|ছিলো|হয়েছিল|হয়েছিলো',
);

// Sunday first, as getUTCDay counts. Full names are matched as the start of a word, so
// "fridays" and "শুক্রবারে" count; short forms that are also words ("mon", "sat") are left out.
const WEEKDAYS = [
  ['sunday|robibar|robbar|rabibar|roibar|রবিবার|রোববার', ''],
  ['monday|sombar|shombar|somobar|সোমবার', ''],
  ['tuesday|mongolbar|mongalbar|mangalbar|মঙ্গলবার', 'tue|tues'],
  ['wednesday|budhbar|budbar|buddhobar|বুধবার', 'wed'],
  [
    'thursday|brihospotibar|brihoshpotibar|brihaspatibar|bishudbar|bisudbar|বৃহস্পতিবার',
    'thu|thurs',
  ],
  ['friday|shukrobar|sukrobar|shukkurbar|sukkurbar|শুক্রবার', 'fri'],
  ['saturday|shonibar|sonibar|shanibar|শনিবার', ''],
].map(
  ([full, short]) =>
    new RegExp(
      `${BEFORE}(?:${full})${short ? `|${words(short).source}` : ''}`,
      'u',
    ),
);

const MONTHS = [
  'january|jan|জানুয়ারি|জানুয়ারী',
  'february|feb|ফেব্রুয়ারি|ফেব্রুয়ারী',
  'march|mar|মার্চ',
  'april|apr|এপ্রিল',
  'may|মে',
  'june|jun|জুন',
  'july|jul|জুলাই',
  'august|aug|আগস্ট|অগাস্ট',
  'september|sept|sep|সেপ্টেম্বর',
  'october|oct|অক্টোবর',
  'november|nov|নভেম্বর',
  'december|dec|ডিসেম্বর',
];

// A month name stands alone ("5 marks" is not 5 March), with a Bangla ending at most
const MONTH = `((?:${MONTHS.join('|')})(?:ের|র|ে|তে)?)${AFTER}\\.?`;
const DAY = '(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?';
const YEAR = '(\\d{4})';

// Day month year, month day year, and DD.MM.YYYY, in that order of groups
const DATE = new RegExp(
  [
    `${BEFORE}${DAY}\\s*(?:of\\s+)?${MONTH}(?:,?\\s*${YEAR})?`,
    `${BEFORE}${MONTH}\\s+${DAY}(?:,?\\s*${YEAR})?`,
    `${BEFORE}(\\d{1,2})([./-])(\\d{1,2})(?:[./-](\\d{4}))?${AFTER}`,
  ].join('|'),
  'gu',
);

// Between two dates of a range: "to", "থেকে", a dash, a weekday name or its bracket
const RANGE =
  /^\s*(?:\([^)]*\))?\s*(?:to|till|until|through|থেকে|-|–)\s*(?:[\p{L}\p{M}]+,?\s*)?$/u;

const WEEKLY = /weekly|সাপ্তাহিক/u;

type Found = {
  day: number;
  month: number;
  year: number | null;
  at: number;
  end: number;
};

function clean(text: string) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
}

function toDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`);
}

function iso(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(day: string, count: number) {
  return iso(new Date(toDate(day).getTime() + count * DAY_MS));
}

function valid(day: number, month: number, year: number) {
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Today in Dhaka, whatever the server's own time zone. */
export function dhakaToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(
    now,
  );
}

/**
 * Every date in a text. Digits with dots or dashes need a year, because "8.30" is a time;
 * with a slash ("16/12") they are a date.
 */
function datesIn(text: string): Found[] {
  const found: Found[] = [];

  for (const match of clean(text).matchAll(DATE)) {
    const groups = match.slice(1);
    const monthName = groups[1] ?? groups[3];
    const month = monthName
      ? MONTHS.findIndex((forms) =>
          new RegExp(`^(?:${forms})`, 'u').test(monthName),
        ) + 1
      : Number(groups[8]);
    const day = Number(groups[0] ?? groups[4] ?? groups[6]);
    const yearText = groups[2] ?? groups[5] ?? groups[9];
    const year = yearText ? Number(yearText) : null;

    if (groups[7] && groups[7] !== '/' && year === null) {
      continue;
    }

    if (month >= 1 && month <= 12 && valid(day, month, year ?? 2024)) {
      found.push({
        day,
        month,
        year,
        at: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  return found;
}

function sameDay(found: Found, date: string) {
  const [year, month, day] = date.split('-').map(Number);

  return (
    found.day === day && found.month === month && (found.year ?? year) === year
  );
}

function key(found: Found, year: number) {
  return `${found.year ?? year}-${String(found.month).padStart(2, '0')}-${String(found.day).padStart(2, '0')}`;
}

/** The date of a bare day and month: of last, this or next year, whichever is nearest. */
function nearest(found: Found, today: string) {
  const year = Number(today.slice(0, 4));

  if (found.year !== null) {
    return key(found, found.year);
  }

  const distance = (candidate: string) =>
    Math.abs(toDate(candidate).getTime() - toDate(today).getTime());

  return [year - 1, year, year + 1]
    .map((candidate) => key({ ...found, year: candidate }, candidate))
    .sort((first, second) => distance(first) - distance(second))[0]!;
}

/** The day a message asks about, or null when it names none. */
export function askedDay(text: string, today: string): AskedDay | null {
  const message = clean(text);
  const date = datesIn(message)[0];

  if (date) {
    return { date: nearest(date, today), relative: null };
  }

  const offsets: Record<Relative, number> = {
    today: 0,
    tomorrow: 1,
    dayAfter: 2,
    yesterday: -1,
  };

  for (const [relative, pattern] of RELATIVE) {
    if (pattern.test(message)) {
      return { date: addDays(today, offsets[relative]), relative };
    }
  }

  if (KAL.test(message)) {
    const relative = PAST.test(message) ? 'yesterday' : 'tomorrow';

    return { date: addDays(today, offsets[relative]), relative };
  }

  const weekday = WEEKDAYS.findIndex((pattern) => pattern.test(message));

  if (weekday >= 0) {
    const ahead = (weekday - toDate(today).getUTCDay() + 7) % 7;

    return {
      date: addDays(today, ahead),
      relative: ahead === 0 ? 'today' : null,
    };
  }

  return null;
}

/**
 * The lines of a text that mention a day: its date, a range that holds it, or a line about
 * weekly holidays that names its weekday. Bullets are taken off.
 */
export function mentions(text: string, date: string) {
  const weekday = WEEKDAYS[toDate(date).getUTCDay()]!;

  return text
    .split('\n')
    .filter((line) => {
      const found = datesIn(line);
      const ranged = found.slice(1).some((last, index) => {
        const first = found[index]!;
        const year = Number(date.slice(0, 4));

        return (
          RANGE.test(clean(line).slice(first.end, last.at)) &&
          key(first, year) <= date &&
          date <= key(last, year)
        );
      });

      return (
        ranged ||
        found.some((one) => sameDay(one, date)) ||
        (WEEKLY.test(clean(line)) && weekday.test(clean(line)))
      );
    })
    .map((line) => line.replace(/^\s*[•*-]\s*/, '').trim());
}

/** Whether a text's dates span a day, so a calendar that says nothing about it is complete. */
export function covers(text: string, date: string) {
  const dates = datesIn(text)
    .filter((found) => found.year !== null)
    .map((found) => key(found, found.year!))
    .sort();

  return dates.length > 0 && dates[0]! <= date && date <= dates.at(-1)!;
}

/** Whether a text names the weekly holidays: a "weekly" line with a weekday in it. */
export function namesWeeklyHolidays(text: string) {
  return clean(text)
    .split('\n')
    .some(
      (line) => WEEKLY.test(line) && WEEKDAYS.some((day) => day.test(line)),
    );
}
