"""Measure knowledge search on the real content, and set the chat's score threshold (T5.6).

Rows are embedded as content.py embeds them, and scored as ask_mu_search_content scores
them: the better of a row's two vectors, and with a topic, that topic's rows plus the rows
with no topic. Only kinds admission and service are measured, because find_teacher and
find_office go to directory search. Left out: the search's 0.05 lift for a row that names
the department a question names (ask_mu_search_departments), because 4 of the template
lines name a department, and the lift stays inside the 0.54 to 0.62 range set below.

Two embedders, because neither alone gives the full picture:
- embedder-heldout never saw the validation templates, so its scores on them are honest.
- embedder is the one that serves. It trained on every template, so on those questions it
  flatters itself, and only wording it never saw shows its real scale.
Neither saw a content row, an out_of_scope question, or a topic outside knowledge.RELEVANT.

Questions are synthetic or from the template author, so nothing here counts toward
AI-KNW-01, and the threshold must be measured again on real questions.
Usage: uv run measure_content.py
"""

import json
from collections import Counter
from dataclasses import replace
from itertools import combinations
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from tokenizers import Tokenizer

from compare_models import tfidf_scores
from evaluate import STAND_IN, read_sheet, wilson
from knowledge import TOP
from predict import GENERATED, Network, average, load, softmax
from text import MAX_TOKENS, OUT_OF_SCOPE, STYLES, TOPICS, normalize, passage_text
from train import dataset_rows

CONTENT = Path(__file__).parents[1] / "collectors" / "content"
REPORT = GENERATED / "content-report.json"
MEASURED_KINDS = ("admission", "service")
NO_TOPIC = ""
DIRECTORY_TOPICS = ("find_teacher", "find_office")  # directory search, not this one
VECTORS = {"english": ("en",), "bangla": ("bn",), "better of both": ("en", "bn")}

# The chat answers from the best row at or above this score, and is unsure below it.
# The held-out path reaches 99% right at 0.54, and the shipped embedder lifts trained
# wording near that score by about 0.08, so the true value lies between 0.54 and 0.62.
# Unseen wording shows no lift. A wrong fee costs more than a fallback, so take the high
# end, at the step where the stand-in's real mistakes stop. Measure again on real questions.
THRESHOLD = 0.60
RIGHT_AMONG_ANSWERED = 0.99
GRID = [round(step / 100, 2) for step in range(30, 91)]
SHOWN = (0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80)
RELATED_MARGIN = (
    0.05  # the chat offers rows this close to the best one under its answer
)
NEAR_VECTOR = 0.94
NEAR_TEXT = 0.85
# A hit only needs the right topic, and these two rows hold different figures. Hand-written
# for this check, so it shows the problem and scores nothing.
FEE_QUESTIONS = (
    ("mba fee koto", "fees-graduate"),
    ("mba er fee koto", "fees-graduate"),
    ("what is the mba tuition fee", "fees-graduate"),
    ("how much does the masters programme cost", "fees-graduate"),
    ("এমবিএ এর ফি কত", "fees-graduate"),
    ("মাস্টার্সের খরচ কত", "fees-graduate"),
    ("llm fee koto", "fees-graduate"),
    ("cse fee koto", "fees-undergraduate"),
    ("bba er total cost koto", "fees-undergraduate"),
    ("what is the undergraduate tuition fee", "fees-undergraduate"),
    ("সিএসই পড়তে কত টাকা লাগে", "fees-undergraduate"),
    ("ll.b fee koto", "fees-undergraduate"),
)


def load_rows(folder=CONTENT):
    """Sorted by key, because that is how the search breaks a tie."""
    rows = [
        json.loads(line)
        for path in sorted(folder.glob("*.jsonl"))
        for line in path.read_text("utf-8").splitlines()
    ]
    return sorted(rows, key=lambda row: row["key"])


def passages(rows, language):
    return [f"{row[f'title_{language}']}\n{row[f'body_{language}']}" for row in rows]


def embed_rows(models, rows):
    return {
        language: np.array(
            [models.embed(text, "passage") for text in passages(rows, language)]
        )
        for language in ("en", "bn")
    }


def embed_questions(models, texts):
    return np.array([models.embed(text, "query") for text in texts])


def similarities(questions, vectors):
    return {language: questions @ table.T for language, table in vectors.items()}


def better_of(scores, languages=("en", "bn")):
    return np.max([scores[language] for language in languages], axis=0)


def keep_topic(scores, row_topics, topics):
    """The search's filter. A row with no topic stays, or nothing would ever reach it."""
    keep = (row_topics == np.asarray(topics)[:, None]) | (row_topics == NO_TOPIC)
    return np.where(keep, scores, -np.inf)


def best_first(scores):
    return (-scores).argsort(axis=1, kind="stable")


def found(scores, row_topics, truth, top=TOP):
    """Is a row of the right topic among the first few? A filtered-out row does not count."""
    order = best_first(scores)[:, :top]
    kept = np.take_along_axis(scores, order, axis=1) > -np.inf
    return ((row_topics[order] == np.asarray(truth)[:, None]) & kept).any(axis=1)


def by_style(hits, styles):
    hits, styles = np.asarray(hits), np.asarray(styles)
    scores = {"overall": round(float(hits.mean()), 4), "n": len(hits)}
    for style in STYLES:
        scores[style] = round(float(hits[styles == style].mean()), 4)
    return scores


def search_table(scores, row_topics, truth, styles):
    """Top 3 with each set of vectors, without and with the question's own topic."""
    table = {}
    for name, languages in VECTORS.items():
        plain = better_of(scores, languages)
        table[name] = {
            "no filter": by_style(found(plain, row_topics, truth), styles),
            "topic filter": by_style(
                found(keep_topic(plain, row_topics, truth), row_topics, truth), styles
            ),
        }
    return table


def tfidf_similarities(rows, texts):
    """The baseline reads the whole row, where the embedder stops at 128 tokens."""
    vectorizer = TfidfVectorizer(
        analyzer="char_wb",
        ngram_range=(2, 5),
        sublinear_tf=True,
        preprocessor=normalize,
    )
    vectorizer.fit(passages(rows, "en") + passages(rows, "bn"))
    questions = vectorizer.transform(texts)
    return {
        language: (
            questions @ vectorizer.transform(passages(rows, language)).T
        ).toarray()
        for language in ("en", "bn")
    }


def held_out_topics(questions):
    """understand as finetune.py measured it, by models that never saw these templates."""
    train = [row for row in questions if row["split"] == "train"]
    validation = [row for row in questions if row["split"] == "validation"]
    network = Network(GENERATED / "topics-heldout")
    scores = average(
        tfidf_scores(train, validation),
        np.array([softmax(network(normalize(row["text"]))) for row in validation]),
    )
    labels = np.array(TOPICS)[scores.argmax(axis=1)]
    return {
        row["text"]: (str(label), float(best))
        for row, label, best in zip(validation, labels, scores.max(axis=1))
    }


def answer(scores, row_topics, truth):
    """What the chat would answer from: the best score, and if its row has the right topic."""
    first = best_first(scores)[:, 0]
    top = scores[np.arange(len(scores)), first]
    return top, row_topics[first] == np.asarray(truth)


def sweep(top, right, thresholds=SHOWN):
    table = []
    for threshold in thresholds:
        answered = top >= threshold
        table.append(
            {
                "threshold": threshold,
                "answered": int(answered.sum()),
                "right": int((answered & right).sum()),
                "wrong": int((answered & ~right).sum()),
            }
        )
    return table


def lowest_safe(top, right, target=RIGHT_AMONG_ANSWERED, grid=GRID):
    """The lowest score from which every higher threshold also keeps the target."""
    safe = None
    for threshold in reversed(grid):
        answered = top >= threshold
        if answered.any() and right[answered].mean() < target:
            break
        safe = threshold
    return safe


def spread(scores):
    points = {f"p{p}": np.quantile(scores, p / 100) for p in (5, 25, 50, 75, 95)}
    return {
        "n": len(scores),
        **{name: round(float(value), 3) for name, value in points.items()},
        "max": round(float(np.max(scores)), 3),
        f"share_at_{THRESHOLD}": round(float(np.mean(scores >= THRESHOLD)), 3),
    }


def distributions(scores, row_topics, truth, negatives):
    """Top scores with no filter. Negatives may be a mix of topics with no row at all."""
    top, right = answer(scores, row_topics, truth)
    other_topics = np.where(row_topics != np.asarray(truth)[:, None], scores, -np.inf)
    return {
        "right topic first": spread(top[right]),
        "wrong topic first": spread(top[~right]),
        "best row of a wrong topic": spread(other_topics.max(axis=1)),
        "best row with no topic": spread(scores[:, row_topics == NO_TOPIC].max(axis=1)),
        **{name: spread(table.max(axis=1)) for name, table in negatives.items()},
    }


def lift(served, held_out):
    """How much higher the shipped embedder scores the same questions."""
    return {
        "n": len(served),
        "mean": round(float(np.mean(served - held_out)), 3),
        "median": round(float(np.median(served - held_out)), 3),
    }


def own_text_misses(models, rows, vectors, texts):
    """Rows that their own text cannot bring into the top 3, by how far they fell."""
    order = best_first(better_of(similarities(embed_questions(models, texts), vectors)))
    place = (order == np.arange(len(rows))[:, None]).argmax(axis=1)
    return {rows[i]["key"]: int(place[i]) + 1 for i in np.flatnonzero(place >= TOP)}


def reached(scores, row_topics, truth):
    """Every row in a top 3, with no filter or with the question's own topic."""
    shown = set()
    for table in (scores, keep_topic(scores, row_topics, truth)):
        first = best_first(table)[:, :TOP]
        kept = np.take_along_axis(table, first, axis=1) > -np.inf
        shown.update(first[kept].tolist())
    return shown


def openings_of(rows, language):
    return [
        f"{row[f'title_{language}']}\n{row[f'body_{language}'].splitlines()[0]}"
        for row in rows
    ]


def token_counts(texts):
    tokenizer = Tokenizer.from_file(str(GENERATED / "embedder" / "tokenizer.json"))
    tokenizer.no_truncation()
    tokenizer.no_padding()
    return [len(tokenizer.encode(passage_text(text)).ids) for text in texts]


def near_duplicates(rows, vectors):
    """Pairs a search cannot tell apart: close vectors, or almost the same words."""
    pairs = {}
    for language, table in vectors.items():
        text = TfidfVectorizer(
            analyzer="char_wb",
            ngram_range=(2, 5),
            sublinear_tf=True,
            preprocessor=normalize,
        ).fit_transform(passages(rows, language))
        words = (text @ text.T).toarray()
        close = table @ table.T
        for i, j in combinations(range(len(rows)), 2):
            if close[i, j] >= NEAR_VECTOR or words[i, j] >= NEAR_TEXT:
                best = pairs.setdefault((rows[i]["key"], rows[j]["key"]), [0.0, 0.0])
                best[0] = max(best[0], round(float(close[i, j]), 3))
                best[1] = max(best[1], round(float(words[i, j]), 3))
    return [
        {"rows": pair, "vector": values[0], "text": values[1]}
        for pair, values in sorted(pairs.items(), key=lambda item: -max(item[1]))
    ]


def content_problems(rows, row_topics, asked, measured, served):
    """What search cannot find, and rows that are hard to tell apart."""
    report = {"own_title_misses": {}, "own_opening_misses": {}}
    never = {}
    for name, (models, vectors, scores) in measured.items():
        shown = reached(scores, row_topics, asked["truth"])
        never[name] = {row["key"] for i, row in enumerate(rows) if i not in shown}
        for language in ("en", "bn"):
            titles = [row[f"title_{language}"] for row in rows]
            openings = [row[f"body_{language}"].splitlines()[0] for row in rows]
            report["own_title_misses"][f"{name} {language}"] = own_text_misses(
                models, rows, vectors, titles
            )
            report["own_opening_misses"][f"{name} {language}"] = own_text_misses(
                models, rows, vectors, openings
            )
    has_topic = {row["key"] for row in rows if row["topic"]}
    report["never_in_top_3"] = {
        name: {
            "rows": len(keys),
            "with_a_topic": sorted(keys & has_topic),
            "with_no_topic": sorted(keys - has_topic),
        }
        for name, keys in never.items()
    }
    report["tokens"] = {
        language: {
            "rows_cut_at_128": sum(
                n > MAX_TOKENS for n in token_counts(passages(rows, language))
            ),
            "longest_title_and_opening": max(token_counts(openings_of(rows, language))),
        }
        for language in ("en", "bn")
    }
    report["near_duplicates"] = near_duplicates(rows, measured["shipped"][1])

    # Nothing leads to a row with no topic except a question that lands on another topic
    no_topic = [row for row in rows if not row["topic"]]
    results = [
        served.understand(row[f"title_{language}"])
        for row in no_topic
        for language in ("en", "bn")
    ]
    report["no_topic_rows"] = {
        "rows": len(no_topic),
        "titles_asked": len(results),
        "titles_reaching_search": sum(reaches_search(r, row_topics) for r in results),
    }
    return report


def reaches_search(result, row_topics):
    return result["confident"] and result["topic"] in row_topics


def path_report(scores, rows, row_topics, asked):
    """The path a message takes, with understand from models that never saw the templates."""
    arrives, truth = asked["arrives"], asked["truth"][asked["arrives"]]
    predicted = asked["predicted"][arrives]
    plain = scores[arrives]
    routed = keep_topic(plain, row_topics, predicted)
    top, right = answer(routed, row_topics, truth)
    plain_top, plain_right = answer(plain, row_topics, truth)
    misrouted = predicted != truth
    wrong = (top >= THRESHOLD) & ~right
    second = np.sort(routed, axis=1)[:, -2]
    close = (second >= THRESHOLD) & (top - second < RELATED_MARGIN)
    return {
        "reach_search": int(arrives.sum()),
        "answers_with_a_close_row": int(close.sum()),
        "of": len(arrives),
        "right_topic_predicted": int((~misrouted).sum()),
        "rank_1": {
            "predicted topic filter": by_style(right, asked["styles"][arrives]),
            "no filter": by_style(plain_right, asked["styles"][arrives]),
        },
        "top_3": {
            "predicted topic filter": by_style(
                found(routed, row_topics, truth), asked["styles"][arrives]
            ),
            "no filter": by_style(
                found(plain, row_topics, truth), asked["styles"][arrives]
            ),
        },
        "misrouted_right_first_with_no_filter": int(plain_right[misrouted].sum()),
        "wrong_at_threshold": {
            "wrong topic predicted": int((wrong & misrouted).sum()),
            "row with no topic first": int((wrong & ~misrouted).sum()),
            "rows": dict(
                Counter(
                    rows[i]["key"] for i in best_first(routed)[wrong, 0].tolist()
                ).most_common()
            ),
        },
        "sweep_predicted_topic_filter": sweep(top, right),
        "sweep_no_filter": sweep(plain_top, plain_right),
        "lowest_safe_threshold": lowest_safe(top, right),
    }, top


def embedder_report(models, vectors, scores, rows, row_topics, asked, negatives):
    """Every number for one embedder. `scores` holds both languages' vectors."""
    plain = better_of(scores)
    truth, styles = asked["truth"], asked["styles"]
    no_filter = found(plain, row_topics, truth)
    filtered = keep_topic(plain, row_topics, truth)
    with_filter = found(filtered, row_topics, truth)
    fees = best_first(filtered)[truth == "fees", 0]
    path, top = path_report(plain, rows, row_topics, asked)
    report = search_table(scores, row_topics, truth, styles)
    report["by_topic"] = {
        topic: {
            "n": int((truth == topic).sum()),
            "no filter": round(float(no_filter[truth == topic].mean()), 3),
            "topic filter": round(float(with_filter[truth == topic].mean()), 3),
        }
        for topic in sorted(set(truth.tolist()))
    }
    report["fee_questions_first_row"] = dict(
        Counter(rows[i]["key"] for i in fees.tolist()).most_common()
    )
    report["scores"] = distributions(
        plain,
        row_topics,
        truth,
        {
            name: search_scores(models, texts, vectors)
            for name, texts in negatives.items()
        },
    )
    report["path"] = path
    return report, top


def search_scores(models, texts, vectors):
    return better_of(similarities(embed_questions(models, texts), vectors))


def fee_rows(models, vectors, rows, row_topics):
    """Does the right fee table come up, when any fee row would count as a hit?"""
    texts, wanted = zip(*FEE_QUESTIONS)
    scores = keep_topic(
        search_scores(models, list(texts), vectors), row_topics, ["fees"] * len(texts)
    )
    order = best_first(scores)[:, :TOP]
    keys = np.array([row["key"] for row in rows])[order]
    shown = np.take_along_axis(scores, order, axis=1) > (
        scores.max(axis=1, keepdims=True) - RELATED_MARGIN
    )
    return {
        "questions": len(wanted),
        "right_row_first": int((keys[:, 0] == np.array(wanted)).sum()),
        "right_row_in_top_3": int(
            (keys == np.array(wanted)[:, None]).any(axis=1).sum()
        ),
        "right_row_on_screen": int(
            ((keys == np.array(wanted)[:, None]) & shown).any(axis=1).sum()
        ),
    }


def leaks(models, vectors, rows, row_topics, asked_elsewhere):
    """Questions with no row that still reach search, and what they would be answered."""
    if not asked_elsewhere:
        return []
    scores = keep_topic(
        search_scores(models, [row["text"] for row in asked_elsewhere], vectors),
        row_topics,
        [row["predicted"] for row in asked_elsewhere],
    )
    return [
        {
            "question": row["text"],
            "topic": row["topic"],
            "predicted": row["predicted"],
            "row": rows[int(line.argmax())]["key"],
            "score": round(float(line.max()), 3),
        }
        for row, line in zip(asked_elsewhere, scores)
    ]


def stand_in(served, held_out, rows, vectors, row_topics, trained):
    """The rough end-to-end check: understand, then search. Counts toward nothing."""
    questions = [
        row for row in read_sheet(STAND_IN) if normalize(row["question"]) not in trained
    ]
    texts = np.array([row["question"] for row in questions])
    truth = np.array([row["topic"] for row in questions])
    results = [served.understand(text) for text in texts]
    predicted = np.array([result["topic"] for result in results])
    arrives = np.array([reaches_search(result, row_topics) for result in results])
    wanted = np.isin(truth, row_topics[row_topics != NO_TOPIC])
    chosen = wanted & arrives

    plain = search_scores(served, texts, vectors["shipped"])
    routed = keep_topic(plain, row_topics, predicted)
    top, right = answer(routed[chosen], row_topics, truth[chosen])
    plain_top, plain_right = answer(plain[chosen], row_topics, truth[chosen])
    in_top = found(routed[chosen], row_topics, truth[chosen])
    answered = in_top & (top >= THRESHOLD)
    held_out_top = keep_topic(
        search_scores(held_out, texts, vectors["held_out"]), row_topics, predicted
    )[chosen].max(axis=1)
    first_rows = best_first(routed[chosen])[:, 0]
    return {
        "note": "From the template author. Counts toward nothing.",
        "questions": len(questions),
        "expected_topic_has_rows": int(wanted.sum()),
        "reach_search": int(chosen.sum()),
        "not_reaching": [
            {"question": str(texts[i]), "expected": str(truth[i]), **results[i]}
            for i in np.flatnonzero(wanted & ~arrives)
        ],
        "expected_topic_in_top_3": {
            "topic filter": int(in_top.sum()),
            "no filter": int(found(plain[chosen], row_topics, truth[chosen]).sum()),
            "topic filter, at threshold": int(answered.sum()),
            "wilson_at_threshold": [
                round(value, 3)
                for value in wilson(int(answered.sum()), int(wanted.sum()))
            ],
        },
        "expected_topic_first": {
            "topic filter": int(right.sum()),
            "no filter": int(plain_right.sum()),
        },
        "sweep_topic_filter": sweep(top, right),
        "sweep_no_filter": sweep(plain_top, plain_right),
        "wrong_first_rows": [
            {
                "question": str(texts[chosen][i]),
                "expected": str(truth[chosen][i]),
                "row": rows[first_rows[i]]["key"],
                "score": round(float(top[i]), 3),
            }
            for i in np.argsort(-top)
            if not right[i]
        ],
        "out_of_scope": {
            "questions": int((truth == OUT_OF_SCOPE).sum()),
            "reach_search": int(((truth == OUT_OF_SCOPE) & arrives).sum()),
        },
        "other_topics_reaching_search": int((~wanted & arrives).sum()),
        "shipped_lift_on_unseen_wording": lift(top, held_out_top),
        "right_first_scores": spread(top[right]),
    }


def main():
    served = load()
    held_out = replace(served, embedder=Network(GENERATED / "embedder-heldout"))
    every_row = load_rows()
    rows = [row for row in every_row if row["kind"] in MEASURED_KINDS]
    row_topics = np.array([row["topic"] or NO_TOPIC for row in rows])
    searched = set(row_topics) - {NO_TOPIC}

    every_question, questions = dataset_rows()
    validation = [row for row in questions if row["split"] == "validation"]
    # understand is the only model that saw these, so a wider set is fair to both embedders
    unaugmented = [
        row for row in questions if row["split"] != "final" and not row["augmented"]
    ]
    negatives = {
        "out_of_scope": [r["text"] for r in unaugmented if r["topic"] == OUT_OF_SCOPE],
        "topics with no rows": [
            r["text"]
            for r in unaugmented
            if r["topic"] not in {*searched, *DIRECTORY_TOPICS, OUT_OF_SCOPE}
        ],
    }

    topics = held_out_topics(questions)
    limit = served.topics.meta["threshold"]
    for row in validation:
        row["predicted"], confidence = topics[row["text"]]
        row["arrives"] = row["predicted"] in searched and confidence >= limit
    chosen = [row for row in validation if row["topic"] in searched]
    texts = [row["text"] for row in chosen]
    asked = {
        "truth": np.array([row["topic"] for row in chosen]),
        "styles": np.array([row["style"] for row in chosen]),
        "predicted": np.array([row["predicted"] for row in chosen]),
        "arrives": np.array([row["arrives"] for row in chosen]),
    }
    asked_elsewhere = [
        row
        for row in validation
        if row["arrives"] and row["topic"] not in {*searched, *DIRECTORY_TOPICS}
    ]

    report = {
        "note": "Questions are synthetic or from the template author. Counts toward no "
        "target: AI-KNW-01 has no verdict.",
        "threshold": THRESHOLD,
        "rows": dict(Counter(row["kind"] for row in rows)),
        "rows_with_no_topic": int((row_topics == NO_TOPIC).sum()),
        "questions": len(chosen),
        "questions_by_style": dict(Counter(asked["styles"].tolist())),
        "questions_by_topic": dict(Counter(asked["truth"].tolist())),
        "tfidf": search_table(
            tfidf_similarities(rows, texts), row_topics, asked["truth"], asked["styles"]
        ),
    }

    measured, vectors, tops = {}, {}, {}
    for name, models in (("held_out", held_out), ("shipped", served)):
        vectors[name] = embed_rows(models, rows)
        scores = similarities(embed_questions(models, texts), vectors[name])
        measured[name] = (models, vectors[name], better_of(scores))
        report[name], tops[name] = embedder_report(
            models, vectors[name], scores, rows, row_topics, asked, negatives
        )
        report[name]["fee_rows"] = fee_rows(models, vectors[name], rows, row_topics)
        report[name]["questions_with_no_row_reaching_search"] = leaks(
            models, vectors[name], rows, row_topics, asked_elsewhere
        )

    near = (tops["held_out"] >= 0.5) & (tops["held_out"] < 0.7)
    report["shipped_lift_on_trained_templates"] = {
        "all": lift(tops["shipped"], tops["held_out"]),
        "held_out_score_0.5_to_0.7": lift(
            tops["shipped"][near], tops["held_out"][near]
        ),
    }

    # With no filter the search also holds the directory rows, so measure what they cost
    report["held_out_top_3_with_directory_in_the_pool"] = by_style(
        found(
            search_scores(held_out, texts, embed_rows(held_out, every_row)),
            np.array([row["topic"] or NO_TOPIC for row in every_row]),
            asked["truth"],
        ),
        asked["styles"],
    )

    report["content"] = content_problems(rows, row_topics, asked, measured, served)
    trained = {normalize(row["text"]) for row in every_question}
    report["stand_in"] = stand_in(served, held_out, rows, vectors, row_topics, trained)

    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print(f"\nTHRESHOLD={THRESHOLD:.2f}. Counts toward no target.")


if __name__ == "__main__":
    main()
