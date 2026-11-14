/**
 * An answer's non-empty lines, each bullet with the position of the line its list hangs
 * from, so a bullet is never shown without it (Batch 19d). Same rule as the model
 * service's `lines_of` (services/models/lines.py), whose positions the reply carries.
 */
export type AnswerLine = { text: string; bullet: boolean; head: number | null };

export function linesOf(text: string) {
  const lines: AnswerLine[] = [];
  let head: number | null = null;

  for (const raw of text.split('\n')) {
    const line = raw.trim();

    if (!line) {
      head = null;
      continue;
    }

    const bullet = line.startsWith('•');

    lines.push({ text: line, bullet, head: bullet ? head : null });

    if (!bullet) {
      head = lines.length - 1;
    }
  }

  return lines;
}

/**
 * The positions shown before "Full answer": the picked lines, each list's heading once
 * just before it. Empty when the whole answer shows: nothing picked, every line picked,
 * or positions that do not fit this text.
 */
export function shownPositions(lines: AnswerLine[], picked: number[]) {
  if (picked.some((position) => !lines[position])) {
    return [];
  }

  const shown: number[] = [];

  for (const position of picked) {
    const { head } = lines[position]!;

    if (head !== null && !shown.includes(head)) {
      shown.push(head);
    }

    if (!shown.includes(position)) {
      shown.push(position);
    }
  }

  return shown.length < lines.length ? shown : [];
}
