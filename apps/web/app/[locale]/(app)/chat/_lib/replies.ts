import { Language } from './chat.schema';

export type ChatAnswer = {
  key: string;
  title: string;
  text: string;
  // Bangla when a Banglish conversion failed
  lang: string;
  sourceUrl: string | null;
  reviewed: string;
  needsReview: boolean;
  contact: string | null;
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
      'I’m Ask MU, the assistant for Metropolitan University, Sylhet. I answer from information the university has reviewed, and I show where each answer comes from.',
    decline:
      'Sorry, I can only help with Metropolitan University: admission, services, teachers, offices and notices.',
    unsure:
      'I’m not sure about this one, and I don’t want to guess. Please ask the office:',
    notYet:
      'I don’t have routines, rooms, exams or buses yet. You can check the Notice Hub, or ask the office:',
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
    teacherCount: 'The Directory lists {count} teachers.',
    teacherCountIn: 'The Directory lists {count} teachers in the {department}.',
    contact: 'Contact',
    source: 'Source page',
    reviewed: 'Last reviewed',
    changed:
      'The source page changed after this was reviewed, so this may be out of date.',
    checkSource: 'Check the source page',
    wrong: 'Wrong answer',
    reported: 'Reported. Thank you.',
    reportFailed: 'Could not send. Try again.',
    unverified: 'Unverified',
    official: 'Official',
    directoryNote:
      'The Directory holds the university’s public pages, not staff records.',
    undated: 'No date',
    universityContact: 'Contact the university',
    related: 'Looking for one of these instead?',
    allNotices: 'All notices',
    admission: 'Admission',
    services: 'Services',
    directory: 'Directory',
    notices: 'Notices',
  },
  bangla: {
    greeting:
      'হ্যালো! আমি Ask MU, মেট্রোপলিটন ইউনিভার্সিটির সহকারী। ভর্তি, ফি, সেবা, শিক্ষক বা নোটিশ নিয়ে যা জানতে চান, জিজ্ঞেস করুন।',
    thanks: 'আপনাকেও ধন্যবাদ! আর কিছু জানতে চাইলে জিজ্ঞেস করবেন।',
    bot_identity:
      'আমি Ask MU, মেট্রোপলিটন ইউনিভার্সিটি, সিলেটের সহকারী। ইউনিভার্সিটির যাচাই করা তথ্য থেকে উত্তর দিই, আর প্রতিটি উত্তরের সূত্র দেখাই।',
    decline:
      'দুঃখিত, আমি শুধু মেট্রোপলিটন ইউনিভার্সিটির বিষয়ে সাহায্য করতে পারি: ভর্তি, সেবা, শিক্ষক, অফিস আর নোটিশ।',
    unsure: 'এ বিষয়ে আমি নিশ্চিত নই, তাই অনুমান করে কিছু বলব না। অফিসে জিজ্ঞেস করুন:',
    notYet:
      'রুটিন, রুম, পরীক্ষা আর বাসের তথ্য এখনো আমার কাছে নেই। নোটিশ হাব দেখতে পারেন, অথবা অফিসে জিজ্ঞেস করুন:',
    serviceDown:
      'এখন উত্তর দিতে পারছি না, সিস্টেমের একটা অংশ বন্ধ আছে। একটু পরে আবার চেষ্টা করুন। এর মধ্যে:',
    tooLong: 'মেসেজটি অনেক বড়। ৫০০ অক্ষরের মধ্যে লিখুন।',
    rateLimited: 'খুব দ্রুত মেসেজ পাঠাচ্ছেন। এক মিনিট পরে আবার চেষ্টা করুন।',
    offline: 'মেসেজটি যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।',
    newest: 'সবচেয়ে নতুন নোটিশগুলো:',
    matching: 'এই নোটিশগুলো মিলেছে:',
    noMatch: 'মিলে যায় এমন নোটিশ পাইনি। সবচেয়ে নতুনগুলো দিলাম:',
    noNotices: 'এখনো কোনো নোটিশ নেই।',
    teacherCount: 'ডিরেক্টরিতে মোট {count} জন শিক্ষকের তথ্য আছে।',
    teacherCountIn: 'ডিরেক্টরিতে এই বিভাগের {count} জন শিক্ষকের তথ্য আছে।',
    contact: 'যোগাযোগ',
    source: 'মূল পেজ',
    reviewed: 'সর্বশেষ যাচাই',
    changed: 'যাচাইয়ের পরে মূল পেজটি বদলেছে, তাই এই তথ্য পুরনো হতে পারে।',
    checkSource: 'মূল পেজটি দেখে নিন',
    wrong: 'উত্তরটি ভুল',
    reported: 'জানানো হয়েছে। ধন্যবাদ।',
    reportFailed: 'পাঠানো যায়নি। আবার চেষ্টা করুন।',
    unverified: 'যাচাই করা হয়নি',
    official: 'অফিসিয়াল',
    directoryNote: 'ডিরেক্টরিতে ইউনিভার্সিটির পাবলিক পেজের তথ্য আছে, স্টাফ রেকর্ড নয়।',
    undated: 'তারিখ নেই',
    universityContact: 'ইউনিভার্সিটিতে যোগাযোগ করুন',
    related: 'এগুলোর কোনোটি খুঁজছেন?',
    allNotices: 'সব নোটিশ',
    admission: 'ভর্তি',
    services: 'সেবা',
    directory: 'ডিরেক্টরি',
    notices: 'নোটিশ',
  },
  banglish: {
    greeting:
      'Hello! Ami Ask MU, Metropolitan University-r assistant. Admission, fee, service, teacher ba notice niye ja jante chan, jiggesh korun.',
    thanks: 'Apnakeo dhonnobad! Ar kichu jante chaile jiggesh korben.',
    bot_identity:
      'Ami Ask MU, Metropolitan University, Sylhet-er assistant. University-r jachai kora tottho theke uttor dei, ar protita uttorer source dekhai.',
    decline:
      'Dukkhito, ami shudhu Metropolitan University-r bishoye help korte pari: admission, service, teacher, office ar notice.',
    unsure:
      'Eta niye ami sure na, tai onuman kore kichu bolbo na. Office-e jiggesh korun:',
    notYet:
      'Routine, room, exam ar bus-er tottho ekhono amar kache nai. Notice Hub dekhte paren, othoba office-e jiggesh korun:',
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
    teacherCount: 'Directory-te mot {count} jon teacher-er tottho ache.',
    teacherCountIn:
      'Directory-te ei department-er {count} jon teacher-er tottho ache.',
    contact: 'Jogajog',
    source: 'Source page',
    reviewed: 'Shesh jachai',
    changed:
      'Jachaier pore source page-ta bodleche, tai ei tottho purono hote pare.',
    checkSource: 'Source page-ta dekhe nin',
    wrong: 'Uttor-ta bhul',
    reported: 'Janano hoyeche. Dhonnobad.',
    reportFailed: 'Pathano jay nai. Abar try korun.',
    unverified: 'Jachai kora hoy nai',
    official: 'Official',
    directoryNote:
      'Directory-te university-r public page-er tottho ache, staff record na.',
    undated: 'Tarikh nai',
    universityContact: 'University-te jogajog korun',
    related: 'Egulor konota khujchen?',
    allNotices: 'Shob notice',
    admission: 'Admission',
    services: 'Service',
    directory: 'Directory',
    notices: 'Notice',
  },
} satisfies Record<Language, Record<string, string>>;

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
