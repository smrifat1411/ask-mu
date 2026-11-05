# Dataset sheet: synthetic questions

**This dataset is synthetic.** No real person wrote these sentences. Scores on it count toward no target (AI spec, section 9).

| Item | Value |
|---|---|
| Purpose | Cold-start training for the Question and Language models |
| Source | `templates.txt`, 803 hand-written templates, rendered by `generate.py` |
| Size | 12,388 rows: 9,423 train, 1,645 validation, 1,320 final-fit only |
| Labels | 30 topics and 3 language styles, set by the template, so no row is labelled by hand |
| Version | `dataset_sha256` in `generated/run.json`. The same templates and seed give the same data |
| Personal data | None. Names, rooms and IDs are placeholders used only in training |

## How it is built

1. Render up to 30 sentences from each template.
2. Remove duplicates on normalized text. The same text under two topics stops the run.
3. Split by template, per topic and style, about 80% train and 20% validation.
4. Add one spelling or typing variation per row. Variations of validation rows are marked `final` and never touch validation.

Rows matching a real test question are dropped at training time, and the run records how many.

## Known limits

- **One author.** All wording comes from one person, so held-out templates are easier than real questions.
- **Bangla is thin.** Bangla has fewer rows than Banglish, and character features share nothing with Latin text.
- **Out of scope is open-ended.** Its templates sample a few subjects, and real messages will reach others.
- **Names are generic.** Real teacher, room and bus stop names differ from the placeholders.

Replace this data with reviewed real questions as they arrive (AI spec, section 9, stages 2 and 3).
