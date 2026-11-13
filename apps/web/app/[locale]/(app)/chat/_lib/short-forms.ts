/**
 * Short forms written out before the models read a message, because they never learned
 * them: "who is vc?" scored 0.27 against the Vice Chancellor's row where "vice chancellor"
 * scored 0.65, and the speller read ভিসি as ভিসা (visa), so the chat declined it. The
 * written-out words are what the directory matches against a person's post.
 * ponytail: two posts, the ones people asked for; add a line when a live miss shows another.
 */
const ENGLISH = /(?<![\p{L}\p{N}@.-])(pro[\s-]*)?v\.?c\.?(?![\p{L}\p{N}@])/giu;

// The case ending stays on the written-out word: ভিসির is উপাচার্যের
const BANGLA =
  /(?<![\p{L}\p{M}])(প্রো[\s-]*)?ভি[\s.-]?সি(র|এর|কে)?(?![\p{L}\p{M}])/gu;

const BANGLA_ENDINGS: Record<string, string> = { র: 'ের', এর: 'ের', কে: 'কে' };

export function expandShortForms(text: string) {
  return text
    .replace(ENGLISH, (_, pro?: string) =>
      pro ? 'pro vice chancellor' : 'vice chancellor',
    )
    .replace(
      BANGLA,
      (_, pro?: string, ending?: string) =>
        `${pro ? 'উপ-' : ''}উপাচার্য${ending ? BANGLA_ENDINGS[ending] : ''}`,
    );
}
