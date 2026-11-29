import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { notify } from '../../lib/notify';
import { loadSettings } from './settings';
import { notifyRoomInvite } from './notifications';
import { acceptRoomInvite, getRoomInvites, watchMyInvites } from './invites';

// Turns book room invites into notifications on this phone, for as long as Echo is running (open, or recently sent to
// the background). The invites are checked when the app starts or comes back to the front, and whenever the inviter's
// app pings this reader's invite channel. Each invite notifies once per device; the ones already shown are remembered
// per account. Tapping the notification joins the room and opens it. Missed ones wait in the Community tab.

const seenKey = (userId: string) => `echo.invites.notified.${userId}`;
const KEEP_SEEN = 200;
// The same tap can be reported twice (listener and "last response" at launch); handle it once.
const handledTaps = new Set<string>();

async function loadSeen(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(seenKey(userId));
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/** Joins the invite's room and opens it (from a tapped notification or the Community tab). */
export async function joinFromInvite(inviteId: string, roomName?: string) {
  const roomId = await acceptRoomInvite(inviteId);
  router.push({ pathname: '/Test/room', params: { id: roomId, ...(roomName ? { title: roomName } : {}) } });
}

function openTapped(response: Notifications.NotificationResponse | null) {
  if (!response) return;
  const data = response.notification.request.content.data as { kind?: string; inviteId?: string; roomName?: string } | undefined;
  if (data?.kind !== 'room-invite' || !data.inviteId || handledTaps.has(response.notification.request.identifier)) return;
  handledTaps.add(response.notification.request.identifier);
  joinFromInvite(data.inviteId, data.roomName).catch((e: Error) => {
    notify('Couldn’t join the room', e.message);
    router.push('/Test/community');
  });
}

/** Mount once, near the top of the app. Does nothing on the web, where the invites still show in Community. */
export function useInviteAlerts() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let userId: string | null = null;
    let stopWatch: (() => void) | null = null;
    let checking = false;
    let again = false;

    const check = async () => {
      const me = userId;
      if (!me) return;
      if (checking) { again = true; return; }
      checking = true;
      try {
        const invites = await getRoomInvites();
        const seen = await loadSeen(me);
        const fresh = invites.filter((invite) => !seen.includes(invite.id));
        if (fresh.length && me === userId) {
          await AsyncStorage.setItem(seenKey(me), JSON.stringify([...fresh.map((i) => i.id), ...seen].slice(0, KEEP_SEEN))).catch(() => {});
          await loadSettings();
          // Oldest first, so the newest ends up on top; a backlog is capped at a few.
          for (const invite of fresh.slice(0, 3).reverse()) await notifyRoomInvite(invite);
        }
      } catch {
        // Offline or signed out mid-check; the next ping or return to the app tries again.
      } finally {
        checking = false;
        if (again) { again = false; void check(); }
      }
    };

    const start = (next: string | null) => {
      if (next === userId) return;
      stopWatch?.();
      stopWatch = null;
      userId = next;
      if (!next) return;
      stopWatch = watchMyInvites(next, () => void check());
      void check();
    };

    supabase.auth.getSession().then(({ data }) => start(data.session?.user.id ?? null)).catch(() => {});
    const { data: auth } = supabase.auth.onAuthStateChange((_event, session) => start(session?.user.id ?? null));
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') void check(); });
    const taps = Notifications.addNotificationResponseReceivedListener(openTapped);
    // A tap that launched the app: wait a moment so the navigator is ready.
    Notifications.getLastNotificationResponseAsync().then((r) => setTimeout(() => openTapped(r), 600)).catch(() => {});

    return () => {
      stopWatch?.();
      auth.subscription.unsubscribe();
      app.remove();
      taps.remove();
    };
  }, []);
}
