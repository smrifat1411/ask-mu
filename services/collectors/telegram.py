"""Telegram collector (FR-NTC-02): a bot that reads posts from connected channels.

    TELEGRAM_BOT_TOKEN=... uv run telegram.py

To connect a channel, make the bot its admin, then add it on the admin Sources page (by
@username or chat ID, Batch 24). Posts from any other chat are ignored: anyone can add a
bot to their own channel, and that must not put their posts in the hub.

The offset is not saved. Telegram forgets an update once a later offset is asked for,
so after a restart it sends the unconfirmed ones again, and saving is safe to repeat.
It keeps updates for 24 hours, so a bot that is down for longer loses those posts.

NOTE: files are linked through the public post, not copied. A file in a private channel
has no link a guest can open, so those posts need copying into notice_files first.
"""

import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

import psycopg

from notices import (
    MAX_BODY,
    MAX_TITLE,
    categorize,
    connect,
    content_hash,
    mark_failure,
    mark_success,
    save_notice,
    update_notice,
)

POLL_SECONDS = 50
RETRY_SECONDS = 30
# The post itself is at fault, so trying again cannot help. Anything else, such as the
# database being down or a missing grant, must stop before the post is confirmed.
BAD_POST_ERRORS = (
    KeyError,
    TypeError,
    ValueError,
    psycopg.DataError,
    psycopg.IntegrityError,
)


def post_text(post) -> str:
    text = (post.get("text") or post.get("caption") or "").replace("\x00", "")
    return "\n".join(line.rstrip() for line in text.strip().splitlines())


def file_mark(post) -> str:
    """Two posts with only a file differ in nothing else, so the file joins the hash."""
    files = post.get("photo") or [post.get("document") or {}]
    file_id = files[-1].get("file_unique_id")
    return f"|{file_id}" if file_id else ""


def parse_post(post, source):
    # message_id 0 is a post Telegram has not really sent yet
    if not post.get("message_id"):
        return None
    text = post_text(post)
    document = post.get("document")
    # Pinned messages, stickers and polls are not notices
    if not (text or document or post.get("photo")):
        return None

    lines = text.splitlines()
    # A first line of only emoji or dashes is decoration, not a title
    first = next(
        (i for i, line in enumerate(lines) if any(c.isalnum() for c in line)), None
    )
    if first is not None:
        title = lines[first].strip()[:MAX_TITLE]
        body = "\n".join(lines[first + 1 :]).strip()
        if len(lines[first].strip()) > MAX_TITLE:
            body = text
    else:
        file_name = (document or {}).get("file_name", "")
        title = file_name.rsplit(".", 1)[0] or f"New post in {source['name']}"
        body = ""

    published = datetime.fromtimestamp(post["date"], timezone.utc)
    username = post["chat"].get("username")
    url = f"https://t.me/{username}/{post['message_id']}" if username else None
    album = post.get("media_group_id")
    return {
        "title": title,
        "body": body[:MAX_BODY] or None,
        "published_at": published,
        "category": categorize(title),
        "trust": source["config"].get("trust", "unverified"),
        "department": source["config"].get("department"),
        # An album arrives as one update per photo, but it is one notice
        "external_id": f"album:{album}" if album else str(post["message_id"]),
        "original_url": url,
        "attachment_url": url if document or post.get("photo") else None,
        "content_hash": content_hash(title, published, f"{body}{file_mark(post)}"),
    }


def channel_ids(conn):
    rows = conn.execute(
        "select id from public.sources "
        "where kind = 'telegram' and is_active and archived_at is null "
        "and (config ? 'chat_id' or config ? 'username')"
    ).fetchall()
    return [row[0] for row in rows]


def find_source(conn, chat_id, username=None):
    # A channel added by @username before the bot could look it up has no chat ID yet
    row = conn.execute(
        "select id, name, config from public.sources "
        "where kind = 'telegram' and is_active and archived_at is null "
        "and (config ->> 'chat_id' = %s or lower(config ->> 'username') = lower(%s))",
        (str(chat_id), username or ""),
    ).fetchone()
    return {"id": row[0], "name": row[1], "config": row[2]} if row else None


def handle_update(conn, update):
    post = update.get("channel_post") or update.get("edited_channel_post")
    if post is None:
        return None
    chat = post["chat"]
    source = find_source(conn, chat["id"], chat.get("username"))
    if source is None:
        print(
            f"ignored a post from chat {chat['id']} ({chat.get('title')}): not connected"
        )
        return None
    notice = parse_post(post, source)
    if notice is None:
        return None
    with conn.transaction():
        cur = conn.cursor()
        outcome = save_notice(cur, source["id"], notice)
        # This covers edits, and the album caption that arrives after its first photo.
        # A later photo with no text must not blank the notice.
        if (
            outcome == "known"
            and post_text(post)
            and update_notice(cur, source["id"], notice)
        ):
            outcome = "updated"
    print(f"telegram {outcome}: {notice['title'][:60]}")
    return outcome


def poll(conn, get_updates, offset):
    """One round of updates. Returns the offset that confirms them."""
    updates = get_updates(offset)
    bad = 0
    for update in updates:
        try:
            handle_update(conn, update)
        except BAD_POST_ERRORS as error:
            # One bad post must not block every post behind it forever
            bad += 1
            print(
                f"skipped update {update.get('update_id')}: {error!r}", file=sys.stderr
            )
            mark_failure(conn, channel_ids(conn), repr(error))
        offset = update["update_id"] + 1
    if not bad:
        mark_success(conn, channel_ids(conn))
    return offset


def get_updates(token, offset):
    query = {
        "timeout": POLL_SECONDS,
        "allowed_updates": json.dumps(["channel_post", "edited_channel_post"]),
    }
    if offset is not None:
        query["offset"] = offset
    url = f"https://api.telegram.org/bot{token}/getUpdates?{urllib.parse.urlencode(query)}"
    with urllib.request.urlopen(url, timeout=POLL_SECONDS + 10) as response:
        return json.load(response)["result"]


def main():
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not token:
        sys.exit("TELEGRAM_BOT_TOKEN is not set")

    offset = None
    while True:
        try:
            with connect() as conn:
                while True:
                    offset = poll(conn, lambda o: get_updates(token, o), offset)
        except Exception as error:
            # The bot has to outlive a network or database failure. The token is in
            # every request URL, so it must never reach a log or the database.
            message = repr(error).replace(token, "***")
            print(f"telegram failed: {message}", file=sys.stderr)
            try:
                with connect() as conn:
                    mark_failure(conn, channel_ids(conn), message)
            except psycopg.Error:
                pass
            time.sleep(RETRY_SECONDS)


if __name__ == "__main__":
    main()
