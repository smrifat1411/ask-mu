# Dataset sheet: notices

| Item | Value |
|---|---|
| Purpose | Train and judge the Notice and Duplicate models |
| Source | The public university website, collected without any login. No private data |
| Size | 397 labelled notices from 2014-12-05 to 2026-11-02. 394 after exact reposts are removed |
| Split | By time. 319 before 2024-06-01 train, 75 after test, because notices arrive over time |
| Labels | `notice_labels.csv`, set from `docs/step-04-notice-label-guide.md`. **No person has checked them yet** |
| Synthetic rows | `notice_templates.txt`, 103 rows, training only: 60 for categories the website barely has, 43 added so Bangla covers every category. 73 of the 103 are Bangla |
| Text | `generated/notices.csv`, exported from the local database. Not in Git |

| Category | Older | Newest | Synthetic |
|---|---|---|---|
| exam | 119 | 13 | 10 |
| holiday | 81 | 22 | 8 |
| event | 46 | 13 | 8 |
| class_change | 36 | 16 | 8 |
| general | 36 | 9 | 9 |
| result | 0 | 2 | 20 |
| payment | 1 | 0 | 20 |
| admission | 0 | 0 | 20 |

33 notices are marked `class_cancel` and 5 `exam_change`, for AI-NTC-02. `notice_duplicates.csv` holds the 6 real repost pairs.

## Checks

- A training line sharing 8 words in a row with a test notice stops `--test`. That rule exists because this happened once.
- The same text under two labels stops the run.
- Bangla notices are 8 of the newest and 2 of the older. With synthetic rows, the tested model trained on 75 Bangla rows of 422, so most of its Bangla is synthetic. `notice_bangla_check.csv` adds 31 rows that count toward no target.

## Known limits

- **No person has checked the labels.** Every score here measures agreement with these labels. `notice_second_labels.csv` will be the first human check, with target kappa 0.75.
- **Website only.** No Telegram post has been collected, and their style will differ.
- **Old notices.** Most rows are years old, and wording changes.
- **3 notices have no body,** so the model sees only their title.
