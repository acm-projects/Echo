import { signedInClient } from './supabaseRows';
import { supabase as sharedClient } from '../../lib/supabase';
import { getMyFriendships } from '../../lib/db/friends';
import { NotSignedIn } from './community';

// Book room invites (room_invites, see the room_invites migration). A member invites a friend; the invite waits in the
// friend's Community tab until they join or decline, and their phone shows a notification while Echo is open
// (data/inviteAlerts.ts). Joining through an invite works for private rooms too.
//
// Sending an invite also pings the friend's Broadcast channel `room-invites:<their id>`. The ping carries nothing: the
// friend's app re-reads its invites through my_room_invites(), so a stray ping can only cause a refresh.

export type RoomInvite = {
  id: string;
  roomId: string;
  roomName: string;
  bookTitle: string;
  visibility: 'public' | 'private';
  inviterId: string;
  inviterName: string;
  inviterAvatar: string | null;
  createdAt: string;
};

type InviteRow = {
  id: string; room_id: string; room_name: string; book_title: string; visibility: 'public' | 'private';
  inviter_id: string; inviter_name: string; inviter_avatar: string | null; created_at: string;
};

async function client() {
  const c = await signedInClient();
  if (!c) throw new NotSignedIn();
  return c;
}

const fail = (error: { message?: string } | null, fallback: string) => {
  if (error) throw new Error(error.message || fallback);
};

/** Invites waiting for the signed-in reader, newest first (ones for rooms they've since joined are left out). */
export async function getRoomInvites(): Promise<RoomInvite[]> {
  const { supabase } = await client();
  const { data, error } = await supabase.rpc('my_room_invites');
  fail(error, 'Could not load your invites.');
  return ((data ?? []) as InviteRow[]).map((r) => ({
    id: r.id, roomId: r.room_id, roomName: r.room_name, bookTitle: r.book_title, visibility: r.visibility,
    inviterId: r.inviter_id, inviterName: r.inviter_name, inviterAvatar: r.inviter_avatar, createdAt: r.created_at,
  }));
}

/** Joins the invite's room. Returns the room's id. */
export async function acceptRoomInvite(inviteId: string): Promise<string> {
  const { supabase } = await client();
  const { data, error } = await supabase.rpc('accept_room_invite', { p_invite: inviteId });
  fail(error, 'Could not join the room.');
  return data as string;
}

export async function declineRoomInvite(inviteId: string) {
  const { supabase } = await client();
  const { error } = await supabase.rpc('decline_room_invite', { p_invite: inviteId });
  fail(error, 'Could not decline the invite.');
}

/** Invites a friend to a room the reader is in, and pings their app so the invite shows straight away. */
export async function inviteToRoom(roomId: string, userId: string) {
  const { supabase } = await client();
  const { error } = await supabase.rpc('invite_to_room', { p_room: roomId, p_user: userId });
  fail(error, 'Could not send the invite.');
  pingInvitee(userId);
}

function pingInvitee(userId: string) {
  const channel = sharedClient.channel(`room-invites:${userId}`);
  channel.subscribe((status) => {
    if (status !== 'SUBSCRIBED') return;
    void channel.send({ type: 'broadcast', event: 'invite', payload: {} }).finally(() => { void sharedClient.removeChannel(channel); });
  });
  // Don't leave the channel open if it never connects.
  setTimeout(() => { void sharedClient.removeChannel(channel); }, 10_000);
}

/** Listens for invite pings to this reader. Returns a stop function. */
export function watchMyInvites(userId: string, onPing: () => void) {
  const channel = sharedClient.channel(`room-invites:${userId}`, { config: { broadcast: { self: false } } });
  channel.on('broadcast', { event: 'invite' }, () => onPing()).subscribe();
  return () => { void sharedClient.removeChannel(channel); };
}

export type InvitableFriend = { id: string; name: string; username: string; avatarPath: string | null; invited: boolean };

/** The reader's friends who aren't in the room yet, and whether they've already been invited to it. */
export async function getInvitableFriends(roomId: string, memberIds: string[]): Promise<InvitableFriend[]> {
  const { supabase, userId } = await client();
  const [{ friends }, sent] = await Promise.all([
    getMyFriendships(supabase),
    supabase.from('room_invites').select('invitee_id').eq('room_id', roomId).eq('inviter_id', userId).eq('status', 'pending'),
  ]);
  const members = new Set(memberIds);
  const invited = new Set(((sent.data ?? []) as Array<{ invitee_id: string }>).map((r) => r.invitee_id));
  return friends
    .map(({ other_user: u }) => ({ id: u.id, name: u.display_name || u.username, username: u.username, avatarPath: u.avatar_url ?? null, invited: invited.has(u.id) }))
    .filter((f) => !members.has(f.id))
    .sort((a, b) => a.name.localeCompare(b.name));
}
