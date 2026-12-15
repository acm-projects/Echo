import AsyncStorage from '@react-native-async-storage/async-storage';

// Presentation helper: a hidden switch (five quick taps on Help & support's intro line) that keeps the demo book off this
// device's lists of the reader's books, so a fresh upload of it can be shown. While it's on, every copy of the demo
// book is hidden, the server's automatic shelf copy included, whenever it was made, except the ones uploaded on this
// device since the switch went on: the copy made during the demo still appears. Switching it off and on again hides
// those too. Nothing on screen shows the switch's state.
//
// Kept on this device only, per account. With nothing saved yet, the presenter's account (DEMO_OWNER) starts hidden and
// every other account starts shown.

const DEMO_OWNER = '0ba503d8-5db1-4a86-9f8d-de2550389ba0';
// The demo book (Harry Potter), plus The Night Ferry, the demo book before it, so its old copies stay hidden too.
const DEMO_TITLES = ['harry potter', 'night ferry'];
const keyFor = (userId: string) => `echo.shelf.tucked.${userId}`;
const titleKey = (title: string) => title.toLowerCase().replace(/\.(pdf|epub|txt|md)$/, '').replace(/\s*\(\d+\)$/, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const demoCopies = (books: Array<{ id: string; title: string }>) => books.filter((book) => DEMO_TITLES.includes(titleKey(book.title))).map((book) => book.id);

// hidden: whether the switch is on. shown: demo copies uploaded on this device while it was on, which stay visible.
type Tucked = { hidden: boolean; shown: string[] };
const cache = new Map<string, Tucked>();

async function load(userId: string): Promise<Tucked> {
  const cached = cache.get(userId);
  if (cached) return cached;
  let state: Tucked = { hidden: userId === DEMO_OWNER, shown: [] };
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    const saved = raw ? (JSON.parse(raw) as unknown) : null;
    // Saved by the older version as the list of hidden book ids: any ids meant on, an empty list meant off.
    if (Array.isArray(saved)) state = { hidden: saved.length > 0, shown: [] };
    else if (saved && typeof saved === 'object') {
      const value = saved as Partial<Tucked>;
      state = { hidden: Boolean(value.hidden), shown: Array.isArray(value.shown) ? value.shown : [] };
    }
  } catch {
    // Unreadable storage: keep the default.
  }
  cache.set(userId, state);
  return state;
}

async function save(userId: string, state: Tucked) {
  cache.set(userId, state);
  await AsyncStorage.setItem(keyFor(userId), JSON.stringify(state)).catch(() => {});
}

/** The ids hidden for this account, given its full list of books. */
export async function tuckedBookIds(userId: string, books: Array<{ id: string; title: string }>): Promise<Set<string>> {
  const { hidden, shown } = await load(userId);
  if (!hidden) return new Set();
  return new Set(demoCopies(books).filter((id) => !shown.includes(id)));
}

/** Hides every copy of the demo book, or shows them again. Returns whether they're hidden now. */
export async function toggleTucked(userId: string, _books?: Array<{ id: string; title: string }>) {
  const { hidden } = await load(userId);
  await save(userId, { hidden: !hidden, shown: [] });
  return !hidden;
}

/** A book was just uploaded on this device: it stays visible whatever the switch or the cover rule below says. */
export async function keepUploadVisible(bookId: string) {
  const userId = await signedInUserId().catch(() => null);
  if (!userId) return;
  const uploads = await loadUploads(userId);
  if (!uploads.has(bookId)) {
    uploads.add(bookId);
    await AsyncStorage.setItem(uploadsKeyFor(userId), JSON.stringify([...uploads].slice(-200))).catch(() => {});
  }
  const state = await load(userId);
  if (state.hidden && !state.shown.includes(bookId)) await save(userId, { hidden: true, shown: [...state.shown, bookId] });
}

// ---- books without a cover (demo branch) ---------------------------------------------------------------------------
// Old test uploads have no cover, so they're kept off every list of the reader's books for the presentation. A book
// uploaded on this device is always shown, cover or not: a PDF's cover takes a moment to appear, and a TXT or EPUB
// never gets one. Unlike the switch above, this isn't something to flip; delete these lines to show them again.

const uploadsKeyFor = (userId: string) => `echo.shelf.uploads.${userId}`;
const uploadsCache = new Map<string, Set<string>>();

async function loadUploads(userId: string) {
  const cached = uploadsCache.get(userId);
  if (cached) return cached;
  let ids: string[] = [];
  try {
    const raw = await AsyncStorage.getItem(uploadsKeyFor(userId));
    const saved = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(saved)) ids = saved.filter((id): id is string => typeof id === 'string');
  } catch {
    // Unreadable storage: nothing remembered.
  }
  const set = new Set(ids);
  uploadsCache.set(userId, set);
  return set;
}

/** The ids of this account's books that have no cover and weren't uploaded on this device. */
export async function coverlessBookIds(userId: string, books: Array<{ id: string; cover_image_path?: string | null }>) {
  const uploads = await loadUploads(userId);
  return new Set(books.filter((book) => !book.cover_image_path && !uploads.has(book.id)).map((book) => book.id));
}

// ---- the demo narrator ---------------------------------------------------------------------------------------------
// A ready-made voice on the presenter's account ("Dumbledore": an elderly British man, wise, warm and gently
// whimsical), kept out of the voice lists while hidden. If designing a voice live takes longer than
// NARRATOR_FAILSAFE_SECONDS, or the request fails (a Gemini error, say), it appears instead (armNarratorFailsafe) and
// stays shown until its own switch hides it again (five quick taps on "Can I change the narrator's voice?" in Help &
// support). It's separate from the book's switch: neither one changes the other.

export const DEMO_NARRATOR_VOICE = 'voice_3gqefpckswuv';
const narratorKeyFor = (userId: string) => `echo.studio.tucked.${userId}`;
const narratorCache = new Map<string, boolean>();

async function signedInUserId() {
  const { supabase } = await import('../../lib/supabase');
  return (await supabase.auth.getSession()).data.session?.user.id ?? null;
}

/** Whether the demo narrator is hidden for this account. With nothing saved, hidden for the presenter (like the book). */
export async function narratorTucked(userId: string): Promise<boolean> {
  const cached = narratorCache.get(userId);
  if (cached !== undefined) return cached;
  let hidden = userId === DEMO_OWNER;
  try {
    const raw = await AsyncStorage.getItem(narratorKeyFor(userId));
    if (raw !== null) hidden = raw === '1';
  } catch {}
  narratorCache.set(userId, hidden);
  return hidden;
}

export async function setNarratorTucked(userId: string, hidden: boolean) {
  narratorCache.set(userId, hidden);
  await AsyncStorage.setItem(narratorKeyFor(userId), hidden ? '1' : '0').catch(() => {});
}

/** Flips only the demo narrator for whoever is signed in. Returns whether it's hidden now. */
export async function toggleNarratorTucked() {
  const userId = await signedInUserId();
  if (!userId) return false;
  const next = !(await narratorTucked(userId));
  await setNarratorTucked(userId, next);
  return next;
}

/** Drops the demo narrator from a voice list while it's hidden for the signed-in reader (and clears it as selected). */
export async function withoutTuckedNarrator<T extends { voices: Array<{ id: string }>; selectedId: string | null }>(state: T): Promise<T> {
  if (!state.voices.some((voice) => voice.id === DEMO_NARRATOR_VOICE)) return state;
  const userId = await signedInUserId().catch(() => null);
  if (!userId || !(await narratorTucked(userId))) return state;
  return {
    ...state,
    voices: state.voices.filter((voice) => voice.id !== DEMO_NARRATOR_VOICE),
    selectedId: state.selectedId === DEMO_NARRATOR_VOICE ? null : state.selectedId,
  };
}

/**
 * Call when Create is tapped. While the demo narrator is hidden, it's shown after `seconds` (from this call) unless the
 * returned cancel runs first, then `onReveal` runs. While it's shown, this does nothing.
 */
export type NarratorFailsafe = {
  /** Stops the timer (the voice finished in time, or the studio was left). */
  disarm: () => void;
  /** Shows the ready-made voice now, if it's still hidden (the request failed). Resolves to whether it was shown. */
  fireNow: () => Promise<boolean>;
};

/**
 * Arms the failsafe for one Create tap: after `seconds`, or as soon as fireNow is called, the ready-made voice is shown
 * and onReveal runs. Does nothing while that voice is already shown.
 */
export function armNarratorFailsafe(seconds: number, onReveal: () => void): NarratorFailsafe {
  const startedAt = Date.now();
  let cancelled = false;
  let fired = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const user = signedInUserId().catch(() => null);
  const reveal = async () => {
    if (cancelled || fired) return false;
    const userId = await user;
    if (cancelled || fired || !userId || !(await narratorTucked(userId))) return false;
    fired = true;
    if (timer) clearTimeout(timer);
    await setNarratorTucked(userId, false);
    if (!cancelled) onReveal();
    return true;
  };
  void (async () => {
    const userId = await user;
    if (cancelled || !userId || !(await narratorTucked(userId)) || cancelled) return;
    timer = setTimeout(() => { void reveal(); }, Math.max(0, seconds * 1000 - (Date.now() - startedAt)));
  })();
  return {
    disarm: () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    },
    fireNow: reveal,
  };
}
