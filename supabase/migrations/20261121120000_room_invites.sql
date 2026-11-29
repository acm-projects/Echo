-- =============================================================================
-- Migration: room_invites
--
--   A member of a book room invites one of their friends to it. The invite waits
--   for the friend (Community tab, plus a notification on their phone while Echo
--   is open) until they join or decline. Joining through an invite works for
--   private rooms too, without the invite code.
--
--   invite_to_room(p_room, p_user)   -> the invite's id
--   my_room_invites()                -> pending invites for the signed-in reader
--   accept_room_invite(p_invite)     -> the room's id (the reader is now a member)
--   decline_room_invite(p_invite)
-- =============================================================================

create table public.room_invites (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.book_rooms (id) on delete cascade,
  inviter_id  uuid not null references public.users (id)      on delete cascade,
  invitee_id  uuid not null references public.users (id)      on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at  timestamptz not null default now(),
  responded_at timestamptz,
  constraint room_invites_no_self check (inviter_id <> invitee_id)
);

-- One open invite per person per room (asking again just keeps the existing one).
create unique index room_invites_one_pending on public.room_invites (room_id, invitee_id) where status = 'pending';
create index idx_room_invites_invitee on public.room_invites (invitee_id, created_at desc) where status = 'pending';

alter table public.room_invites enable row level security;

-- Readable by the two people it's between; written only through the functions below.
create policy "room_invites: inviter or invitee can read"
  on public.room_invites for select to authenticated
  using (inviter_id = auth.uid() or invitee_id = auth.uid());

revoke insert, update, delete on public.room_invites from anon, authenticated;

create or replace function public.invite_to_room(p_room uuid, p_user uuid)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  found uuid;
begin
  if me is null then raise exception 'Sign in to invite people.'; end if;
  if p_user = me then raise exception 'You''re already here.'; end if;
  if not exists (select 1 from public.room_members where room_id = p_room and user_id = me) then
    raise exception 'Join this room before inviting people to it.';
  end if;
  if not exists (
    select 1 from public.friendships f
     where f.status = 'accepted'
       and ((f.requester_id = me and f.addressee_id = p_user) or (f.requester_id = p_user and f.addressee_id = me))
  ) then
    raise exception 'You can only invite friends.';
  end if;
  if exists (select 1 from public.room_members where room_id = p_room and user_id = p_user) then
    raise exception 'They''re already in this room.';
  end if;

  select id into found from public.room_invites where room_id = p_room and invitee_id = p_user and status = 'pending';
  if found is not null then return found; end if;

  insert into public.room_invites (room_id, inviter_id, invitee_id) values (p_room, me, p_user) returning id into found;
  return found;
end;
$$;

create or replace function public.my_room_invites()
returns table (
  id uuid, room_id uuid, room_name text, book_title text, visibility public.room_visibility,
  inviter_id uuid, inviter_name text, inviter_avatar text, created_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select i.id, r.id, r.name, r.book_title, r.visibility,
         u.id, coalesce(nullif(u.display_name, ''), u.username), u.avatar_url, i.created_at
    from public.room_invites i
    join public.book_rooms r on r.id = i.room_id
    join public.users u on u.id = i.inviter_id
   where i.invitee_id = auth.uid()
     and i.status = 'pending'
     and not exists (select 1 from public.room_members m where m.room_id = i.room_id and m.user_id = auth.uid())
   order by i.created_at desc
   limit 50;
$$;

create or replace function public.accept_room_invite(p_invite uuid)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare
  invite public.room_invites;
begin
  select * into invite from public.room_invites where id = p_invite and invitee_id = auth.uid();
  if invite.id is null then raise exception 'That invite isn''t there any more.'; end if;
  if not exists (select 1 from public.book_rooms where id = invite.room_id) then
    raise exception 'That room was deleted.';
  end if;
  insert into public.room_members (room_id, user_id) values (invite.room_id, auth.uid()) on conflict do nothing;
  update public.room_invites set status = 'accepted', responded_at = now() where id = invite.id and status = 'pending';
  return invite.room_id;
end;
$$;

create or replace function public.decline_room_invite(p_invite uuid)
returns void
language sql volatile security definer set search_path = public
as $$
  update public.room_invites set status = 'declined', responded_at = now()
   where id = p_invite and invitee_id = auth.uid() and status = 'pending';
$$;

revoke execute on function public.invite_to_room(uuid, uuid)   from public, anon;
revoke execute on function public.my_room_invites()            from public, anon;
revoke execute on function public.accept_room_invite(uuid)     from public, anon;
revoke execute on function public.decline_room_invite(uuid)    from public, anon;
grant  execute on function public.invite_to_room(uuid, uuid)   to authenticated;
grant  execute on function public.my_room_invites()            to authenticated;
grant  execute on function public.accept_room_invite(uuid)     to authenticated;
grant  execute on function public.decline_room_invite(uuid)    to authenticated;
