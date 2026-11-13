"""Put a mistyped word back, using the words people write to Ask MU (Batch 18).

A word the vocabulary knows stays as it is. An unknown word becomes the most common known
word one edit away: a letter left out, added, changed, or two neighbours swapped. Nothing
further, because two edits away a short word is already another word.

The vocabulary is the question dataset and the content rows, written by train.py into
generated/vocabulary.json, so the service corrects towards exactly the words its models
learned. Test questions are not in it.

The vocabulary is small, so many real words are missing from it, and "jano" would become
"jabo". Words that are real but unknown to it are kept as typed: those in the Dakshina
lexicon (Bangla and Banglish, saved with the vocabulary) and whole words of the question
network's tokenizer (English and Bangla, added when the service loads). Measured on the
stand-in questions, that kept 23 of the 37 real words it changed and lost 10 of 193 fixes.
The service then reads a message both ways and keeps the one its model is surer of
(predict.py), which covers most of the rest. measure_typos.py has the numbers.
"""

import json
import re
from collections import Counter, defaultdict

from text import normalize

MIN_WORD = 4  # an unknown short word is more often a real word than a slip
# Latin letters, or Bangla letters with their vowel signs; digits end a word
WORD = re.compile("[a-z]+|[ঀ-৥ৰ-৿]+")


def words_in(text):
    return WORD.findall(normalize(text))


def deletes(word):
    return {word[:at] + word[at + 1 :] for at in range(len(word))}


def one_edit(first, second):
    """True if one deletion, insertion, change or swap of neighbours turns one into the other."""
    if abs(len(first) - len(second)) > 1 or first == second:
        return False
    start = 0
    while start < min(len(first), len(second)) and first[start] == second[start]:
        start += 1
    a, b = first[start:], second[start:]
    return (
        a[1:] == b[1:]  # changed
        or a[1:] == b  # deleted
        or a == b[1:]  # inserted
        or (len(a) == len(b) >= 2 and a[0] == b[1] and a[1] == b[0] and a[2:] == b[2:])
    )


class Speller:
    def __init__(self, counts, keep=()):
        self.counts = counts
        self.keep = set(keep)  # real words, left as typed
        self.index = defaultdict(set)
        for word in counts:
            for key in deletes(word) | {word}:
                self.index[key].add(word)

    @classmethod
    def from_texts(cls, texts, keep=()):
        return cls(Counter(word for text in texts for word in words_in(text)), keep)

    @classmethod
    def load(cls, path, keep=()):
        saved = json.loads(path.read_text("utf-8"))
        return cls(saved["counts"], {*saved["keep"], *keep})

    def save(self, path):
        """Only the kept words it would change, because the rest change nothing."""
        keep = sorted(word for word in self.keep if self.nearest(word) != word)
        path.write_text(
            json.dumps(
                {"counts": dict(sorted(self.counts.items())), "keep": keep},
                ensure_ascii=False,
            )
        )

    def word(self, word):
        return word if word in self.keep else self.nearest(word)

    def nearest(self, word):
        if len(word) < MIN_WORD or word in self.counts:
            return word
        near = {
            known
            for key in deletes(word) | {word}
            for known in self.index.get(key, ())
            if one_edit(word, known)
        }
        # The most common, and the first in order on a tie, so the result never varies
        return min(near, key=lambda known: (-self.counts[known], known), default=word)

    def __call__(self, text):
        return WORD.sub(lambda match: self.word(match.group()), normalize(text))

