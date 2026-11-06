# Dataset sheet: Dakshina Bengali lexicon

| Item | Value |
|---|---|
| Purpose | Train and judge the Banglish word model |
| Source | [Dakshina dataset v1.0](https://github.com/google-research-datasets/dakshina), the Bengali romanization lexicon, `bn/lexicons/bn.translit.sampled.{train,dev,test}.tsv` |
| Licence | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The dataset is provided as is, without warranty |
| Authors | Brian Roark, Lawrence Wolf-Sonkin, Christo Kirov, Sabrina J. Mielke, Cibu Johny, Işın Demirşahin and Keith Hall |
| Cite | Processing South Asian Languages Written in the Latin Script: the Dakshina Dataset. Proceedings of LREC 2020, pages 2413 to 2423 |
| Changes made here | Rows with a digit in the word are dropped, and words go through `clean()`. The files themselves are unchanged |
| Row | A Bangla word, one spelling a person gave it, and how many times that spelling was recorded |
| Personal data | None. Words were sampled from Wikipedia |
| Text | `generated/dakshina/`, 3.8 MB. Not in Git |
| Version | `dataset_sha256` in `meta.json`. `train_banglish.py --download` refuses any other file |

| Split | Rows in the file | Words used | Pairs used | Recorded spellings | Spellings per word |
|---|---|---|---|---|---|
| train | 94,546 | 24,996 | 94,532 | 132,271 | 3.78 |
| dev | 9,279 | 2,500 | 9,279 | 13,036 | 3.71 |
| test | 9,228 | 2,500 | 9,228 | 13,012 | 3.69 |

The 14 rows left out of train are the 4 words with a digit, such as `২জি`. Serving never sends digits to the model.

## How it is built

`uv run --group train train_banglish.py --download` reads the 2 GB archive as a stream, saves the three files, and stops. Bengali comes first in the archive, so this reads a few MB and takes seconds.

## Checks

- The authors split by word, and also keep the lemmas of dev and test words out of train. No word is shared between splits here, before or after `clean()`.
- Settings are chosen on dev. The test split is read only by `--test`, which refuses a second look.
- The Latin side of all three splits holds only a to z.

## Known limits

- **Volunteered spellings, not typed chat.** People were asked how they would write a word. Some spellings are unusual (`aanaa`, `upadangooloke`), and all of them count as right.
- **Almost no native word with a dotted letter.** Only 405 of the 24,996 train words hold `য়`, `ড়` or `ঢ়`, and most are loanwords. Everyday words such as `হয়`, `সময়` and `কোথায়` are in no split. In the 297 real answers these letters are in 11.6% of words, so the test split cannot show how the model does on them. The [model card](banglish-model.md) has what this costs.
- **Wikipedia words.** There are many names and few university terms. 79.0% of the words in the real answers appear in train or dev.
- **Harder than real text, on one side.** Test lemmas are unseen, while real answers repeat common words. So word accuracy here says little about one real sentence.
- **Single words.** No sentence context, so a word has one spelling wherever it appears.
- **Share-alike.** Anything adapted from this data keeps CC BY-SA 4.0 and its attribution. Whether that reaches the trained weights is a licensing question for a person (see the [model card](banglish-model.md)).
