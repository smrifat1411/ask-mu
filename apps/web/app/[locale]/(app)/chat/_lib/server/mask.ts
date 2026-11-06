import 'server-only';

const EMAIL = /\S+\s*@\s*\S+/g;

// \p{Nd} covers Latin and Bangla digits alike. The separators are what people put inside
// a Student ID or a phone number, including the invisible ones a keyboard can leave.
const DIGIT_RUN = /\p{Nd}(?:[\s\p{Pd}\p{Cf}.,:;/\\_()+#*]*\p{Nd}){4,}/gu;

/**
 * For anything saved from chat, because people type their Student ID (NFR-PRV-03).
 * Emails go first, so the digits inside one do not leave half an address.
 */
export function maskPrivate(text: string) {
  return text.replace(EMAIL, '[email]').replace(DIGIT_RUN, '[number]');
}
