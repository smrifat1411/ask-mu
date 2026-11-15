import { Language } from './chat.schema';

export type ChatAnswer = {
  key: string;
  title: string;
  text: string;
  // Bangla when a Banglish conversion failed
  lang: string;
  sourceUrl: string | null;
  // An uploaded file's name and page, shown in place of "Source page"
  sourceLabel: string | null;
  // The row exists only in the other language, so the card says so
  onlyIn: 'en' | 'bn' | null;
  reviewed: string;
  // Approved by the automatic rule, not read by a person
  auto: boolean;
  needsReview: boolean;
  contact: string | null;
  // The page that lists every row of this kind (Admission or Services), or none
  page: string | null;
  // The lines of `text` to show first, by position among its non-empty lines; the rest
  // folds under "Full answer". Empty when no line stands out: the whole text shows.
  lines: number[];
};

export type ChatNotice = {
  id: string;
  title: string;
  date: string | null;
  // The date block on the card: "09" and "Nov", in the reply's language
  day: string | null;
  month: string | null;
  unverified: boolean;
};

export type ChatLink = { href: string; label: string };

export type ChatReply = {
  language: Language;
  text: string | null;
  // Refused unread: the text goes back in the input
  refused: boolean;
  answers: ChatAnswer[];
  // Rows as close as the answer, for when it picked the wrong one of them
  related: ChatAnswer[];
  notices: ChatNotice[];
  contact: string | null;
  links: ChatLink[];
  // A count reply's number, shown large, in the reply's digits
  count: string | null;
  // Part of the system is down, so the reply shows that state, not an answer
  down: boolean;
  // Questions to ask next, in the reply's style
  next: string[];
  // A follow-on ("urgent hole?") answered from the answer before it: that question
  followsOn: string | null;
};

export const LANGUAGE_TAGS: Record<Language, string> = {
  english: 'en',
  bangla: 'bn',
  banglish: 'bn-Latn',
};

/**
 * Everything chat says on its own. Replies follow the message, not the interface
 * locale, so these are not i18n strings. Facts never live here: a row, a contact
 * or a notice is shown as it is, beside these words.
 */
export const REPLIES = {
  english: {
    greeting:
      'Hello! I’m Ask MU, the assistant for Metropolitan University. Ask me about admission, fees, services, teachers or notices.',
    thanks: 'You’re welcome! Ask me any time.',
    bot_identity:
      'I’m Ask MU, an assistant for Metropolitan University, Sylhet. I answer from the university’s public information, checked by a person, and I show where each answer comes from. I was built by MD Rifat Hossain, a CSE student at Metropolitan University, as a project for the Artificial Intelligence Lab course, supervised by Bushra Azmat Hussain, Lecturer, Department of CSE.',
    builder: 'MD Rifat Hossain on GitHub',
    decline:
      'Sorry, I can only help with Metropolitan University: admission, services, teachers, offices and notices.',
    unsure:
      'I’m not sure about this one, and I don’t want to guess. Please ask the office:',
    ownResult:
      'I can’t see your own results or CGPA: they are personal, and I only know what the university publishes. The Controller of Examinations or your department office can tell you:',
    notYet:
      'I don’t have routines, rooms or exams yet. You can check the Notice Hub, or ask the office:',
    bus: 'I don’t have bus times or where a bus is now: the university has not published them. Here is what I have:',
    dayIs: '{day}: {date}.',
    dayToday: 'Today',
    dayTomorrow: 'Tomorrow',
    dayAfter: 'The day after tomorrow',
    dayYesterday: 'Yesterday',
    dayThat: 'That day',
    calendarSays: 'The academic calendar says:',
    noticesSay: 'These notices mention that day:',
    nothingListed:
      'The academic calendar and the notices of the last two months list no holiday or closure for it.',
    notCovered:
      'The academic calendar I have does not reach that day yet, so check the latest notices.',
    serviceDown:
      'I can’t answer right now because part of the system is down. Please try again soon. In the meantime:',
    tooLong: 'That message is too long. Please keep it within 500 characters.',
    rateLimited:
      'You’re sending messages too quickly. Please wait a minute and try again.',
    offline: 'That didn’t go through. Check your connection and try again.',
    newest: 'These are the newest notices:',
    matching: 'These notices match:',
    noMatch: 'I couldn’t find a matching notice. These are the newest:',
    noNotices: 'There are no notices yet.',
    routines: 'These are the newest class routines. Open one for its PDF:',
    teacherCount: 'The Directory lists {count} teachers.',
    teacherCountIn: 'The Directory lists {count} teachers in the {department}.',
    contact: 'Contact',
    source: 'Source page',
    page: 'page',
    onlyEn: 'This answer is in English only.',
    onlyBn: 'This answer is in Bangla only.',
    reviewed: 'Last reviewed',
    approvedAuto: 'Approved automatically',
    changed:
      'The source page changed after this was reviewed, so this may be out of date.',
    checkSource: 'Check the source page',
    helpful: 'Helpful?',
    helpfulYes: 'Yes, helpful',
    helpfulNo: 'Not helpful',
    thanksVote: 'Thanks!',
    sentVote: 'Sent. Thank you.',
    nhTitle: 'What went wrong?',
    nhText:
      'An admin reads this to improve the answers. Your name is not kept.',
    nhMissed: 'It did not answer my question',
    nhWrong: 'The information is wrong',
    nhNote: 'Anything to add? For example: the fee changed this term',
    nhSend: 'Send',
    close: 'Close',
    reportFailed: 'Could not send. Try again.',
    unverified: 'Unverified',
    official: 'Official',
    directoryNote:
      'The Directory holds the university’s public pages, not staff records.',
    undated: 'No date',
    universityContact: 'Contact the university',
    related: 'Looking for one of these instead?',
    allNotices: 'All notices',
    allRoutines: 'All routines',
    admission: 'Admission',
    services: 'Services',
    directory: 'Directory',
    notices: 'Notices',
    seeAll: 'See all {count} teachers',
    fullList: 'See the full list',
    openAdmission: 'Open Admission',
    openServices: 'Open Services',
    found: 'Here’s what I found:',
    following: 'Following on from “{question}”:',
    fullAnswer: 'Full answer',
    moreLines: '{count} more lines',
  },
  bangla: {
    greeting:
      'হ্যালো! আমি Ask MU, মেট্রোপলিটন ইউনিভার্সিটির সহকারী। ভর্তি, ফি, সেবা, শিক্ষক বা নোটিশ নিয়ে যা জানতে চান, জিজ্ঞেস করুন।',
    thanks: 'আপনাকেও ধন্যবাদ! আর কিছু জানতে চাইলে জিজ্ঞেস করবেন।',
    bot_identity:
      'আমি Ask MU, মেট্রোপলিটন ইউনিভার্সিটি, সিলেটের সহকারী। ইউনিভার্সিটির প্রকাশিত তথ্য থেকে, একজন মানুষের যাচাই করা উত্তর দিই, আর প্রতিটি উত্তরের সূত্র দেখাই। আমাকে বানিয়েছেন মেট্রোপলিটন ইউনিভার্সিটির সিএসই শিক্ষার্থী মো. রিফাত হোসেন, আর্টিফিশিয়াল ইন্টেলিজেন্স ল্যাব কোর্সের প্রজেক্ট হিসেবে, সিএসই বিভাগের প্রভাষক বুশরা আজমত হোসেনের তত্ত্বাবধানে।',
    builder: 'MD Rifat Hossain-এর GitHub',
    decline:
      'দুঃখিত, আমি শুধু মেট্রোপলিটন ইউনিভার্সিটির বিষয়ে সাহায্য করতে পারি: ভর্তি, সেবা, শিক্ষক, অফিস আর নোটিশ।',
    unsure: 'এ বিষয়ে আমি নিশ্চিত নই, তাই অনুমান করে কিছু বলব না। অফিসে জিজ্ঞেস করুন:',
    ownResult:
      'আপনার নিজের রেজাল্ট বা সিজিপিএ আমি দেখতে পারি না: এগুলো ব্যক্তিগত তথ্য, আর আমি শুধু ইউনিভার্সিটির প্রকাশিত তথ্য জানি। পরীক্ষা নিয়ন্ত্রকের অফিস বা আপনার বিভাগের অফিস জানাতে পারবে:',
    notYet:
      'রুটিন, রুম আর পরীক্ষার তথ্য এখনো আমার কাছে নেই। নোটিশ হাব দেখতে পারেন, অথবা অফিসে জিজ্ঞেস করুন:',
    bus: 'বাসের সময় বা বাস এখন কোথায়, সে তথ্য আমার কাছে নেই: বিশ্ববিদ্যালয় তা প্রকাশ করেনি। যা আছে:',
    dayIs: '{day}: {date}।',
    dayToday: 'আজ',
    dayTomorrow: 'আগামীকাল',
    dayAfter: 'পরশু',
    dayYesterday: 'গতকাল',
    dayThat: 'সেই দিন',
    calendarSays: 'একাডেমিক ক্যালেন্ডারে আছে:',
    noticesSay: 'এই নোটিশগুলোতে দিনটির কথা আছে:',
    nothingListed:
      'একাডেমিক ক্যালেন্ডারে আর গত দুই মাসের নোটিশে এই দিনের কোনো ছুটি বা বন্ধের কথা নেই।',
    notCovered:
      'আমার কাছে থাকা একাডেমিক ক্যালেন্ডার এখনো এই দিন পর্যন্ত পৌঁছায়নি, তাই সর্বশেষ নোটিশ দেখে নিন।',
    serviceDown:
      'এখন উত্তর দিতে পারছি না, সিস্টেমের একটা অংশ বন্ধ আছে। একটু পরে আবার চেষ্টা করুন। এর মধ্যে:',
    tooLong: 'মেসেজটি অনেক বড়। ৫০০ অক্ষরের মধ্যে লিখুন।',
    rateLimited: 'খুব দ্রুত মেসেজ পাঠাচ্ছেন। এক মিনিট পরে আবার চেষ্টা করুন।',
    offline: 'মেসেজটি যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।',
    newest: 'সবচেয়ে নতুন নোটিশগুলো:',
    matching: 'এই নোটিশগুলো মিলেছে:',
    noMatch: 'মিলে যায় এমন নোটিশ পাইনি। সবচেয়ে নতুনগুলো দিলাম:',
    noNotices: 'এখনো কোনো নোটিশ নেই।',
    routines: 'সবচেয়ে নতুন ক্লাস রুটিনগুলো। PDF দেখতে একটি খুলুন:',
    teacherCount: 'ডিরেক্টরিতে মোট {count} জন শিক্ষকের তথ্য আছে।',
    teacherCountIn: 'ডিরেক্টরিতে এই বিভাগের {count} জন শিক্ষকের তথ্য আছে।',
    contact: 'যোগাযোগ',
    source: 'মূল পেজ',
    page: 'পৃষ্ঠা',
    onlyEn: 'এই উত্তরটি শুধু ইংরেজিতে আছে।',
    onlyBn: 'এই উত্তরটি শুধু বাংলায় আছে।',
    reviewed: 'সর্বশেষ যাচাই',
    approvedAuto: 'স্বয়ংক্রিয়ভাবে অনুমোদিত',
    changed: 'যাচাইয়ের পরে মূল পেজটি বদলেছে, তাই এই তথ্য পুরনো হতে পারে।',
    checkSource: 'মূল পেজটি দেখে নিন',
    helpful: 'কাজে লেগেছে?',
    helpfulYes: 'হ্যাঁ, কাজে লেগেছে',
    helpfulNo: 'কাজে লাগেনি',
    thanksVote: 'ধন্যবাদ!',
    sentVote: 'পাঠানো হয়েছে। ধন্যবাদ।',
    nhTitle: 'কী সমস্যা ছিল?',
    nhText: 'উত্তরগুলো ভালো করতে একজন অ্যাডমিন এটা পড়েন। আপনার নাম রাখা হয় না।',
    nhMissed: 'আমার প্রশ্নের উত্তর দেয়নি',
    nhWrong: 'তথ্যটা ভুল',
    nhNote: 'আর কিছু বলবেন? যেমন: এই টার্মে ফি বদলেছে',
    nhSend: 'পাঠান',
    close: 'বন্ধ করুন',
    reportFailed: 'পাঠানো যায়নি। আবার চেষ্টা করুন।',
    unverified: 'যাচাই করা হয়নি',
    official: 'অফিসিয়াল',
    directoryNote: 'ডিরেক্টরিতে ইউনিভার্সিটির পাবলিক পেজের তথ্য আছে, স্টাফ রেকর্ড নয়।',
    undated: 'তারিখ নেই',
    universityContact: 'ইউনিভার্সিটিতে যোগাযোগ করুন',
    related: 'এগুলোর কোনোটি খুঁজছেন?',
    allNotices: 'সব নোটিশ',
    allRoutines: 'সব রুটিন',
    admission: 'ভর্তি',
    services: 'সেবা',
    directory: 'ডিরেক্টরি',
    notices: 'নোটিশ',
    seeAll: '{count} জন শিক্ষকের সবাইকে দেখুন',
    fullList: 'পুরো তালিকা দেখুন',
    openAdmission: 'ভর্তির পেজ খুলুন',
    openServices: 'সেবার পেজ খুলুন',
    found: 'যা পেলাম:',
    following: '“{question}”-এর সূত্র ধরে:',
    fullAnswer: 'পুরো উত্তর',
    moreLines: 'আরও {count} লাইন',
  },
  banglish: {
    greeting:
      'Hello! Ami Ask MU, Metropolitan University-r assistant. Admission, fee, service, teacher ba notice niye ja jante chan, jiggesh korun.',
    thanks: 'Apnakeo dhonnobad! Ar kichu jante chaile jiggesh korben.',
    bot_identity:
      'Ami Ask MU, Metropolitan University, Sylhet-er assistant. University-r publish kora tottho theke, ekjon manusher jachai kora uttor dei, ar protita uttorer source dekhai. Amake baniyechen Metropolitan University-r CSE student MD Rifat Hossain, Artificial Intelligence Lab course-er project hishebe, CSE department-er Lecturer Bushra Azmat Hussain-er tottwabodhane.',
    builder: 'MD Rifat Hossain-er GitHub',
    decline:
      'Dukkhito, ami shudhu Metropolitan University-r bishoye help korte pari: admission, service, teacher, office ar notice.',
    unsure:
      'Eta niye ami sure na, tai onuman kore kichu bolbo na. Office-e jiggesh korun:',
    ownResult:
      'Apnar nijer result ba CGPA ami dekhte pari na: egulo personal tottho, ar ami shudhu university-r publish kora tottho jani. Controller of Examinations-er office ba apnar department office janate parbe:',
    notYet:
      'Routine, room ar exam-er tottho ekhono amar kache nai. Notice Hub dekhte paren, othoba office-e jiggesh korun:',
    bus: 'Bus-er time ba bus ekhon kothay, sei tottho amar kache nai: university eta publish kore nai. Ja ache:',
    dayIs: '{day}: {date}.',
    dayToday: 'Aj',
    dayTomorrow: 'Kal',
    dayAfter: 'Porshu',
    dayYesterday: 'Gotokal',
    dayThat: 'Oi din',
    calendarSays: 'Academic calendar-e ache:',
    noticesSay: 'Ei notice gulote oi diner kotha ache:',
    nothingListed:
      'Academic calendar ar gotho dui masher notice-e oi diner kono chuti ba bondho-r kotha nai.',
    notCovered:
      'Amar kache thaka academic calendar ekhono oi din porjonto jay nai, tai latest notice dekhe nin.',
    serviceDown:
      'Ekhon uttor dite parchi na, system-er ekta ongsho bondho ache. Ektu pore abar try korun. Ei fake:',
    tooLong: 'Message-ta onek boro. 500 okkhorer moddhe likhun.',
    rateLimited:
      'Khub taratari message pathacchen. Ek minute pore abar try korun.',
    offline: 'Message-ta jay nai. Internet dekhe abar try korun.',
    newest: 'Shobcheye notun notice gulo:',
    matching: 'Ei notice gulo mileche:',
    noMatch: 'Mile emon notice pai nai. Shobcheye notun gulo dilam:',
    noNotices: 'Ekhono kono notice nai.',
    routines: 'Shobcheye notun class routine gulo. PDF dekhte ekta khulun:',
    teacherCount: 'Directory-te mot {count} jon teacher-er tottho ache.',
    teacherCountIn:
      'Directory-te ei department-er {count} jon teacher-er tottho ache.',
    contact: 'Jogajog',
    source: 'Source page',
    page: 'page',
    onlyEn: 'Ei uttor shudhu English-e ache.',
    onlyBn: 'Ei uttor shudhu Banglay ache.',
    reviewed: 'Shesh jachai',
    approvedAuto: 'Automatic onumodito',
    changed:
      'Jachaier pore source page-ta bodleche, tai ei tottho purono hote pare.',
    checkSource: 'Source page-ta dekhe nin',
    helpful: 'Kaje legeche?',
    helpfulYes: 'Hae, kaje legeche',
    helpfulNo: 'Kaje lageni',
    thanksVote: 'Dhonnobad!',
    sentVote: 'Pathano hoyeche. Dhonnobad.',
    nhTitle: 'Ki shomossa chilo?',
    nhText:
      'Uttor-gulo bhalo korte ekjon admin eta poren. Apnar nam rakha hoy na.',
    nhMissed: 'Amar proshner uttor dey nai',
    nhWrong: 'Tottho-ta bhul',
    nhNote: 'Ar kichu bolben? Jemon: ei term-e fee bodleche',
    nhSend: 'Pathan',
    close: 'Bondho korun',
    reportFailed: 'Pathano jay nai. Abar try korun.',
    unverified: 'Jachai kora hoy nai',
    official: 'Official',
    directoryNote:
      'Directory-te university-r public page-er tottho ache, staff record na.',
    undated: 'Tarikh nai',
    universityContact: 'University-te jogajog korun',
    related: 'Egulor konota khujchen?',
    allNotices: 'Shob notice',
    allRoutines: 'Shob routine',
    admission: 'Admission',
    services: 'Service',
    directory: 'Directory',
    notices: 'Notice',
    seeAll: '{count} jon teacher-er shobaike dekhun',
    fullList: 'Puro list dekhun',
    openAdmission: 'Admission page khulun',
    openServices: 'Service page khulun',
    found: 'Ja pelam:',
    following: '“{question}” er sutro dhore:',
    fullAnswer: 'Puro uttor',
    moreLines: 'Aro {count} line',
  },
} satisfies Record<Language, Record<string, string>>;

type Next = Record<Language, [string, string]>;

// Each question, in the three styles, checked on the real content (2026-11-12): it reaches
// its topic with confidence and its best row scores at least 0.6, so a chip never leads to
// "not sure". Check again after the content or the models change.
const Q = {
  scholarship: ['Merit scholarships?', 'মেধা বৃত্তি কত?', 'scholarship koto?'],
  apply: [
    'How do I apply for admission?',
    'ভর্তির আবেদন কীভাবে করব?',
    'admission apply kivabe korbo?',
  ],
  deadline: [
    'When is the admission deadline?',
    'ভর্তির শেষ তারিখ কবে?',
    'admission deadline kobe?',
  ],
  eligibility: [
    'Admission eligibility?',
    'ভর্তির যোগ্যতা কী?',
    'admission eligibility ki?',
  ],
  fees: [
    'What are the undergraduate tuition fees?',
    'সিএসই-র ফি কত?',
    'undergraduate tuition fee koto?',
  ],
  certificate: [
    'How do I get my certificate?',
    'সার্টিফিকেট কীভাবে তুলব?',
    'certificate kivabe tulbo?',
  ],
  transcript: [
    'Transcript fees?',
    'ট্রান্সক্রিপ্টের ফি কত?',
    'transcript fee koto?',
  ],
  oneStop: [
    'What is One Stop Service?',
    'ওয়ান স্টপ সার্ভিস কী?',
    'one stop service ki?',
  ],
  library: [
    'library membership?',
    'লাইব্রেরি কখন খোলা থাকে?',
    'library membership?',
  ],
  career: ['Career services?', 'ক্যারিয়ার সেবা কী?', 'career service ki?'],
  history: [
    'When was the university founded?',
    'বিশ্ববিদ্যালয় কবে প্রতিষ্ঠিত হয়?',
    'university er history bolo',
  ],
  clubs: [
    'What clubs are there?',
    'বিশ্ববিদ্যালয়ে কী কী ক্লাব আছে?',
    'varsity te ki ki club ache?',
  ],
  notices: [
    'Show the latest notices',
    'সর্বশেষ নোটিশ দেখাও',
    'latest notice dekhao',
  ],
  holidays: ['Holidays this term?', 'এই টার্মের ছুটি কবে?', 'puja-r chuti kobe?'],
  teachers: [
    'How many CSE teachers?',
    'সিএসই-তে কয়জন শিক্ষক?',
    'cse te koyjon teacher',
  ],
  faculty: [
    'Who are the CSE teachers?',
    'সিএসই-র শিক্ষক কারা?',
    'cse faculty list?',
  ],
} satisfies Record<string, [string, string, string]>;

function next(first: keyof typeof Q, second: keyof typeof Q): Next {
  return {
    english: [Q[first][0], Q[second][0]],
    bangla: [Q[first][1], Q[second][1]],
    banglish: [Q[first][2], Q[second][2]],
  };
}

/** Two questions to offer after a reply, by its topic, never the one just asked. */
export const NEXT: Record<string, Next> = {
  fees: next('scholarship', 'apply'),
  scholarship: next('fees', 'eligibility'),
  programmes: next('eligibility', 'fees'),
  eligibility: next('apply', 'deadline'),
  admission_steps: next('deadline', 'eligibility'),
  admission_deadline: next('apply', 'fees'),
  transcript: next('certificate', 'oneStop'),
  certificate: next('transcript', 'oneStop'),
  one_stop: next('transcript', 'certificate'),
  library: next('oneStop', 'career'),
  career: next('library', 'oneStop'),
  about_university: next('clubs', 'career'),
  clubs: next('history', 'career'),
  academic_calendar: next('notices', 'deadline'),
  latest_notice: next('holidays', 'deadline'),
  notice_search: next('holidays', 'deadline'),
  find_teacher: next('teachers', 'notices'),
  find_office: next('teachers', 'notices'),
  // A count reply: find_teacher asked how many
  count: next('faculty', 'notices'),
};

/** The short line before an answer (Batch 19d); none when the reply has its own text. */
export function leadOf(reply: ChatReply) {
  if (reply.answers.length === 0 || reply.text || reply.count !== null) {
    return null;
  }

  const labels = REPLIES[reply.language];

  return reply.followsOn
    ? labels.following.replace('{question}', reply.followsOn)
    : labels.found;
}

export function emptyReply(language: Language, text: string | null): ChatReply {
  return {
    language,
    text,
    refused: false,
    answers: [],
    related: [],
    notices: [],
    contact: null,
    links: [],
    count: null,
    down: false,
    next: [],
    followsOn: null,
  };
}

/**
 * The style when the model cannot be asked. The script settles Bangla. Latin text could
 * be either, so it follows the conversation, and English opens one.
 */
export function styleWithoutModel(text: string, conversation?: Language) {
  if (/\p{Script=Bengali}/u.test(text)) {
    return 'bangla';
  }

  return conversation ?? 'english';
}
