-- Only presentation order is stored here; groups, scores and game snapshots are unchanged.
begin;
create table if not exists public.tier_group_orders (
 group_id text primary key references public.card_groups(id),
 card_ids uuid[] not null default '{}',
 revision integer not null default 0 check(revision>=0),
 updated_at timestamptz not null default now()
);
alter table public.tier_group_orders enable row level security;
revoke all on public.tier_group_orders from anon,authenticated;
grant select on public.tier_group_orders to anon,authenticated;
grant all on public.tier_group_orders to service_role;
drop policy if exists public_tier_read on public.tier_group_orders;
create policy public_tier_read on public.tier_group_orders for select to anon,authenticated using(true);
insert into public.tier_group_orders(group_id)
 select id from public.card_groups where id<>'unclassified' on conflict do nothing;
create or replace function public.save_tier_group(p_group_id text,p_card_ids uuid[],p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare current_order public.tier_group_orders%rowtype; expected_ids uuid[]; result jsonb;
begin
 if p_group_id is null or p_group_id='unclassified' or p_expected_revision is null or p_expected_revision<0
 or p_card_ids is null or cardinality(p_card_ids)>10000 then raise exception 'INVALID_TIER_ORDER';end if;
 perform 1 from public.card_groups where id=p_group_id for update;
 if not found then raise exception 'INVALID_TIER_GROUP';end if;
 insert into public.tier_group_orders(group_id) values(p_group_id) on conflict do nothing;
 select * into current_order from public.tier_group_orders where group_id=p_group_id for update;
 if current_order.revision<>p_expected_revision then raise exception 'TIER_ORDER_CONFLICT';end if;
 -- Lock existing members while validating against the same current catalog as the public page.
 perform id from public.cards where group_id=p_group_id for update;
 select coalesce(array_agg(id),'{}'::uuid[]) into expected_ids from public.card_catalog where group_id=p_group_id;
 if cardinality(p_card_ids)<>cardinality(expected_ids)
 or (select count(distinct x) from unnest(p_card_ids) x)<>cardinality(p_card_ids)
 or not(p_card_ids @> expected_ids and p_card_ids <@ expected_ids) then raise exception 'TIER_CARDS_CHANGED';end if;
 update public.tier_group_orders set card_ids=p_card_ids,revision=revision+1,updated_at=now()
 where group_id=p_group_id returning to_jsonb(tier_group_orders.*) into result;
 return result;
end $$;
revoke all on function public.save_tier_group(text,uuid[],integer) from public,anon,authenticated;
grant execute on function public.save_tier_group(text,uuid[],integer) to service_role;
notify pgrst,'reload schema';
commit;
