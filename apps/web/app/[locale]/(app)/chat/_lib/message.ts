// The message limits the chat screen checks as you type. No zod here: the screen imports
// this, and the schemas' module would put zod (113 KB) in the chat's JavaScript.

export const MAX_MESSAGE = 500; // FR-CHT-09

// Counts what the model service counts: code points, so an emoji is one
export function messageLength(text: string) {
  return [...text.trim()].length;
}
