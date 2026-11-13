"""Load the content files into the database (T4.1).

    uv run content.py
    uv run content.py --reembed   after a new embedder: new vectors for every row

Safe to repeat: rows match by key, and a row that did not change is not touched. Changed
text goes back to draft, because the person approved the old text. The database does that
itself, so this role never writes last_reviewed_at or owner, and nothing here can approve
a row. Only when an admin turns on automatic approval (App settings) does the database
approve a new or changed row by itself, and it audits each one. A key missing from the files is left alone, and so is a row edited in the app: the
edit wins, and the run reports it as kept.

A row with no vector is not searchable, and the next run fills it, so a model outage
never stops loading. Vectors from another embedder do not match the questions' vectors,
so a new embedder needs --reembed; it overwrites in place, so no row is ever unsearchable.
"""

import sys
from collections import Counter

from check_content import check_row, load_rows
from notices import ask_model, connect

FIELDS = (
    "kind",
    "topic",
    "title_en",
    "title_bn",
    "body_en",
    "body_bn",
    "office",
    "contact",
    "source_url",
    "tags",
)
COLUMNS = ", ".join(FIELDS)
# No update when nothing changed, so a repeat run leaves updated_at alone and reports "same"
UPSERT = f"""
    insert into public.content (key, {COLUMNS})
    values (%(key)s, {", ".join(f"%({name})s" for name in FIELDS)})
    on conflict (key) do update
    set {", ".join(f"{name} = excluded.{name}" for name in FIELDS)}
    where content.edited_at is null
      and ({", ".join(f"content.{name}" for name in FIELDS)})
      is distinct from ({", ".join(f"excluded.{name}" for name in FIELDS)})
"""


def load(conn, rows) -> Counter:
    known = dict(conn.execute("select key, edited_at is not null from public.content"))
    counts = Counter()
    seen = set()
    for name, number, row in rows:
        problems = check_row(row)
        # The second copy would win this run and lose the next, and each swap clears the review
        if row.get("key") in seen:
            problems.append("key is used twice")
        seen.add(row.get("key"))
        if problems:
            print(f"{name}:{number} {row.get('key')}: {problems}", file=sys.stderr)
            counts["refused"] += 1
            continue
        values = {
            **{field: row.get(field) for field in FIELDS},
            "key": row["key"],
            "tags": row.get("tags") or [],
        }
        written = conn.execute(UPSERT, values).rowcount
        if written:
            counts["changed" if row["key"] in known else "new"] += 1
        else:
            counts["kept" if known.get(row["key"]) else "same"] += 1
    return counts


def fill_vectors(conn, every=False) -> Counter:
    counts = Counter()
    for language in ("en", "bn"):
        missing = "" if every else f"embedding_{language} is null and "
        rows = conn.execute(
            f"select key, title_{language}, body_{language} from public.content "
            f"where {missing}title_{language} is not null and body_{language} is not null"
        ).fetchall()
        for key, title, body in rows:
            # One failure means the service is down or hung, and a hung one costs the full
            # timeout on every call. The rest just wait for the next run.
            passage = {"text": f"{title}\n{body}", "kind": "passage"}
            found = None if counts["waiting"] else ask_model("/embed", passage)
            if found is None:
                counts["waiting"] += 1
                continue
            conn.execute(
                f"update public.content set embedding_{language} = %s::extensions.vector "
                "where key = %s",
                (str(found["vector"]), key),
            )
            counts["embedded"] += 1
    return counts


def run(conn, rows, every=False) -> Counter:
    return load(conn, rows) + fill_vectors(conn, every)


def main():
    with connect() as conn:
        counts = run(conn, load_rows(), every=sys.argv[1:] == ["--reembed"])
    print(f"content: {dict(counts)}")
    sys.exit(1 if counts["refused"] else 0)


if __name__ == "__main__":
    main()
