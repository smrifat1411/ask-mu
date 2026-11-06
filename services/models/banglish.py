"""Turn Bangla text into Banglish, and never touch a fact on the way (AI-LNG-02).

A Banglish reply is the approved Bangla text, converted. One pass over the text finds
each Bangla word, and only that word goes to the model. Numbers, dates, emails, links
and Latin words never reach it, and its letters are a to z, so it cannot change a fact.

No training code here, so the service and the tests need no PyTorch.
"""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime

ENCODER = "encoder.onnx"
DECODER = "decoder.onnx"
META = "meta.json"
FILES = (ENCODER, DECODER, META)
CACHE = 20000  # words, a few MB, and approved content repeats the same ones
MAX_WORD = 32  # the longest word seen in training is 22 letters
BEAM = 2  # spellings kept open. On dev this gained a point, and 4 or 8 gained no more
PADDING, START, END, FIRST_LETTER = 0, 1, 2, 3  # ids, the same in both alphabets

# Letters and marks of the Bangla block, without digits and signs
LETTERS = "\u0980-\u09e3\u09f0\u09f1\u09fc\u09fe"
JOINERS = "\u200c\u200d"  # invisible, and they sit inside some words
WORD = rf"[{LETTERS}][{LETTERS}{JOINERS}]*"

# ASCII alone is never rewritten, so these exist for the Bangla that can touch a link.
# A Bangla path is part of the link, because "/নোটিশ" is an address. A Bangla ending is
# not, because "bd-তে" only says "at bd". So a link takes Bangla only after a separator.
URL_LETTER = r"[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]"
BANGLA_PATH = rf"(?<=[/?=&#_])[{LETTERS}০-৯{JOINERS}]+(?:-[{LETTERS}০-৯{JOINERS}]+)*"
LINK = rf"(?:https?://|www\.)(?:{URL_LETTER}|{BANGLA_PATH})+"
EMAIL = r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+"

TOKEN = re.compile(
    rf"(?P<keep>{LINK}|{EMAIL})|(?P<word>{WORD})|(?P<sign>[\u0964\u0965\u09e4-\u09ff])"
)
FUSED = re.compile(f"[{LETTERS}]")

# A sign without a Latin form goes, so no Bangla script reaches a Banglish reader
SIGNS = dict.fromkeys(range(0x09E4, 0x0A00)) | str.maketrans(
    {
        **dict(zip("০১২৩৪৫৬৭৮৯", "0123456789")),
        "।": ".",  # danda
        "॥": ".",  # double danda
        "৷": ".",  # a currency sign that many Bangla fonts type as the danda
        "৳": "Tk",
    }
)


def clean(word):
    """Bangla letters have two valid encodings, and joiners change no sound."""
    return (
        unicodedata.normalize("NFC", word).replace("\u200c", "").replace("\u200d", "")
    )


# A month is part of a date, so it comes from this table and not from a guess
MONTHS = {
    clean(word): month
    for word, month in {
        "জানুয়ারি": "January",
        "জানুয়ারী": "January",
        "ফেব্রুয়ারি": "February",
        "ফেব্রুয়ারী": "February",
        "মার্চ": "March",
        "এপ্রিল": "April",
        "মে": "May",
        "জুন": "June",
        "জুলাই": "July",
        "আগস্ট": "August",
        "অগাস্ট": "August",
        "সেপ্টেম্বর": "September",
        "অক্টোবর": "October",
        "নভেম্বর": "November",
        "ডিসেম্বর": "December",
    }.items()
}

# The lexicon holds few words with a dotted letter: 1.6% of its words, against 11.6% of
# the words in real answers. So the model spells those worst, and its test score cannot
# show it. These are the frequent ones it gets wrong, and the titles in staff names. None
# is a test word, so that score still holds. A bad spelling is fixed here with no training.
SPELLINGS = MONTHS | {
    clean(word): spelling
    for word, spelling in {
        "ইঞ্জিনিয়ারিং": "engineering",
        "সায়েন্স": "science",
        "সফটওয়্যার": "software",
        "গ্র্যাজুয়েট": "graduate",
        "ক্যারিয়ার": "career",
        "সিনিয়র": "senior",
        "পয়েন্ট": "point",
        "চেয়ারপারসন": "chairperson",
        "অনুযায়ী": "onujayi",
        "বিভাগীয়": "bivagiyo",
        "নিয়ম": "niyom",
        "নিয়মিত": "niyomito",
        "নিয়ন্ত্রক": "niyontrok",
        "নিয়ন্ত্রকের": "niyontroker",
        "সময়": "somoy",
        "সময়ের": "somoyer",
        "যায়": "jay",
        "কোথায়": "kothay",
        "প্রয়োজনীয়": "proyojoniyo",
        "সহায়তা": "sohayota",
        "সত্যায়িত": "sottayito",
        "হওয়া": "howa",
        "হওয়ার": "howar",
        "জানিয়ে": "janiye",
        "মূল্যায়ন": "mullayon",
        "বিষয়টি": "bishoyti",
        "আয়োজন": "ayojon",
        "মো": "Md",
        "মোছা": "Mst",
        "ড": "Dr",
    }.items()
}

VIRAMA = "্"
VOWELS = dict(zip("অআইঈউঊঋএঐওঔ", "o a i i u u ri e oi o ou".split()))
VOWEL_SIGNS = dict(zip("ািীুূৃেৈোৌ", "a i i u u ri e oi o ou".split()))
CONSONANTS = dict(
    zip(
        "কখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহ",
        "k kh g gh ng ch ch j jh n t th d dh n t th d dh n p f b v m j r l sh sh s h".split(),
    )
)
CONSONANTS |= {"\u09a1\u09bc": "r", "\u09a2\u09bc": "r", "\u09af\u09bc": "y"}
CONSONANTS |= {"ক্ষ": "kkh", "জ্ঞ": "gy"}
AFTER_VIRAMA = {"য": "y", "ব": "w"}  # the y and w forms hanging from a conjunct
OTHERS = VOWELS | {"ৎ": "t", "ং": "ng"}
UNIT = re.compile("(ক্ষ|জ্ঞ|[\u0995-\u09b9]\u09bc?)([\u09be-\u09cd]?)|(.)", re.DOTALL)


def rule_based(word):
    """The baseline: a letter map, with the vowel a Bangla consonant carries unwritten.

    That vowel is "o". It goes silent at the end of a word and before a letter with its
    own vowel, except on the first letter of a word or the last letter of a conjunct.
    This also serves a word the model cannot read, since it knows every letter.
    """
    units = UNIT.findall(clean(word))
    letters = []
    for i, (consonant, mark, other) in enumerate(units):
        if not consonant:
            letters.append(OTHERS.get(other, ""))
            continue
        joined = i > 0 and units[i - 1][1] == VIRAMA
        # Consonant and nukta pairs outside the table sound like the plain consonant
        sound = CONSONANTS.get(consonant) or CONSONANTS.get(consonant[0], "")
        letters.append(joined and AFTER_VIRAMA.get(consonant) or sound)
        if mark:
            letters.append(VOWEL_SIGNS.get(mark, ""))
            continue
        ending = i + 1 == len(units)
        vowel_next = not ending and units[i + 1][1] in VOWEL_SIGNS
        if i == 0 or joined or not (ending or vowel_next):
            letters.append("o")
    return "".join(letters)


def to_banglish(text, romanize=rule_based):
    """Convert each Bangla word in the text, and pass everything else through."""

    def convert(match):
        part = match[0]
        if match.lastgroup == "keep":
            # A word fused to a link would read as part of the address once it is Latin
            fused = FUSED.match(match.string, match.end()) and part[-1] != "-"
            return part + "-" if fused else part
        if match.lastgroup == "sign":
            return part.translate(SIGNS)
        word = clean(part)
        return SPELLINGS.get(word) or romanize(word)

    return TOKEN.sub(convert, text)


def log_softmax(logits):
    shifted = logits - logits.max()
    return shifted - np.log(np.exp(shifted).sum())


def likelihood(spelling):
    return spelling[0]


class Romanizer:
    """The trained word model in ONNX form, decoded one letter at a time."""

    def __init__(self, folder):
        self.meta = json.loads((folder / META).read_text("utf-8"))
        self.source = {
            letter: i for i, letter in enumerate(self.meta["source"], FIRST_LETTER)
        }
        self.target = self.meta["target"]
        # A word is too small to share across threads: starting them costs more than it saves
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 1
        self.encoder, self.decoder = (
            onnxruntime.InferenceSession(
                str(folder / name), options, providers=["CPUExecutionProvider"]
            )
            for name in (ENCODER, DECODER)
        )
        self.word = lru_cache(maxsize=CACHE)(self.decode)

    def decode(self, word):
        """Write the word letter by letter, keeping the best few spellings open.

        Only ever taking the likeliest letter can walk into a dead end.
        """
        if len(word) > MAX_WORD or not self.source.keys() >= set(word):
            return rule_based(word)
        ids = np.array([[self.source[letter] for letter in word]], dtype=np.int64)
        memory, state = self.encoder.run(None, {"word": ids})
        spellings, ended = [(0.0, [START], state)], []
        for _ in range(MAX_WORD * 2):
            grown = []
            for total, tokens, state in spellings:
                logits, state = self.decoder.run(
                    None,
                    {
                        "token": np.array(tokens[-1:], dtype=np.int64),
                        "state": state,
                        "memory": memory,
                    },
                )
                scores = log_softmax(logits[0])
                scores[[PADDING, START]] = -np.inf
                for token in scores.argsort()[-BEAM:]:
                    spelling = (total + scores[token], tokens + [int(token)], state)
                    (ended if token == END else grown).append(spelling)
            spellings = sorted(grown, key=likelihood, reverse=True)[:BEAM]
            # A spelling only gets less likely as it grows, so this one cannot be beaten
            if not spellings or (
                ended
                and likelihood(max(ended, key=likelihood)) >= likelihood(spellings[0])
            ):
                break
        if not ended:
            return rule_based(word)
        tokens = max(ended, key=likelihood)[1]
        letters = [self.target[token - FIRST_LETTER] for token in tokens[1:-1]]
        return "".join(letters) or rule_based(word)


def edit_distance(first, second):
    row = list(range(len(second) + 1))
    for i, a in enumerate(first, 1):
        previous, row[0] = row[0], i
        for j, b in enumerate(second, 1):
            previous, row[j] = row[j], min(
                row[j] + 1, row[j - 1] + 1, previous + (a != b)
            )
    return row[-1]


def read_lexicon(path):
    """word -> {spelling: how many people wrote it}. Digits never reach the model."""
    words = {}
    for line in Path(path).read_text("utf-8").splitlines():
        word, spelling, count = line.split("\t")
        if re.fullmatch(WORD, word):
            words.setdefault(clean(word), {})[spelling] = int(count)
    return words


def score(lexicon, convert):
    """Banglish has no one right spelling, so any spelling a person wrote counts as right."""
    right = edits = letters = 0
    for word, spellings in lexicon.items():
        guess = convert(word)
        right += guess in spellings
        distance, length = min((edit_distance(guess, s), len(s)) for s in spellings)
        edits += distance
        letters += length
    return {
        "word_accuracy": right / len(lexicon),
        "cer": edits / letters,
        "words": len(lexicon),
    }
