// Presentation settings. Change the numbers here; the app picks them up on the next reload (no .env, no restart).

/**
 * Narrator failsafe: when making a voice in Voice Studio takes longer than this many seconds (counted from tapping
 * Create), or the request fails (a Gemini error, for example), the ready-made "Dumbledore" voice appears in the list
 * instead. Only while it's hidden; see data/tucked.ts and the "Running the demo" section of README 2.md.
 */
export const NARRATOR_FAILSAFE_SECONDS = 30;

/**
 * Demo jump: tapping chapter 1 ("The Boy Who Lived") of any Harry Potter copy, in the book's chapter list or the
 * player's, starts it at this many seconds instead of the beginning (13:13 = 793 s). Resume and Start listening are
 * unaffected. Set to null to turn it off.
 */
export const HARRY_POTTER_CHAPTER_ONE_START_SEC: number | null = 13 * 60 + 13;

const titleKey = (title: string) => title.toLowerCase().replace(/\.(pdf|epub|txt|md)$/, '').replace(/\s*\(\d+\)$/, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');

/** Where tapping this chapter should start, when the demo jump applies to it; otherwise undefined (the beginning). */
export function demoChapterStart(bookTitle: string | null | undefined, chapterNumber: number, chapterTitle?: string | null) {
  if (HARRY_POTTER_CHAPTER_ONE_START_SEC === null || !bookTitle) return undefined;
  if (titleKey(bookTitle) !== 'harry potter' || chapterNumber !== 1) return undefined;
  if (chapterTitle && !/boy who lived/i.test(chapterTitle)) return undefined;
  return HARRY_POTTER_CHAPTER_ONE_START_SEC;
}
