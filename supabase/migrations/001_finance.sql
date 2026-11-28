-- Apply once in the Supabase SQL Editor or with `supabase db push`.
begin;

create table public.workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version bigint not null default 0 check (version >= 0)
);
create table public.accounts (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  code text not null check (length(code) between 1 and 20),
  name text not null check (length(name) between 1 and 200),
  type text not null check (type in ('asset','liability','equity','income','expense')),
  kind text not null check (kind in ('cash','bank','credit_card','receivable','payable','general')),
  archived boolean not null default false,
  primary key (user_id,id),
  unique (user_id,code),
  check ((kind not in ('cash','bank','receivable') or type = 'asset') and (kind not in ('credit_card','payable') or type = 'liability'))
);
create table public.debts (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  person text not null check (length(person) between 1 and 200),
  direction text not null check (direction in ('receivable','payable')),
  due_date date,
  notes text not null default '' check (length(notes) <= 1000),
  primary key (user_id,id)
);
create table public.schedules (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (length(name) between 1 and 200),
  kind text not null check (kind in ('bill','card')),
  amount bigint not null check (amount between 1 and 999999999999),
  start_date date not null,
  end_date date,
  frequency text not null check (frequency in ('once','weekly','monthly','yearly')),
  target_account_id uuid not null,
  archived boolean not null default false,
  primary key (user_id,id),
  foreign key (user_id,target_account_id) references public.accounts(user_id,id),
  check (end_date is null or end_date >= start_date)
);
create table public.entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  kind text not null check (kind in ('income','expense','transfer','opening','lend','borrow','repayment','bill_payment','card_payment')),
  date date not null,
  amount bigint not null check (amount between 1 and 999999999999),
  description text not null check (length(description) between 1 and 200),
  payee text not null default '' check (length(payee) <= 200),
  account_id uuid not null,
  offset_account_id uuid not null,
  debt_id uuid,
  schedule_id uuid,
  occurrence_date date,
  primary key (user_id,id),
  foreign key (user_id,account_id) references public.accounts(user_id,id),
  foreign key (user_id,offset_account_id) references public.accounts(user_id,id),
  foreign key (user_id,debt_id) references public.debts(user_id,id),
  foreign key (user_id,schedule_id) references public.schedules(user_id,id),
  check (account_id <> offset_account_id),
  check ((schedule_id is null) = (occurrence_date is null)),
  check (date between '1900-01-01' and '2200-12-31')
);
create table public.journal_lines (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id uuid not null,
  ordinal integer not null check (ordinal in (0,1)),
  account_id uuid not null,
  debit bigint not null check (debit between 0 and 999999999999),
  credit bigint not null check (credit between 0 and 999999999999),
  primary key (user_id,entry_id,ordinal),
  foreign key (user_id,entry_id) references public.entries(user_id,id),
  foreign key (user_id,account_id) references public.accounts(user_id,id),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);
create table public.workspace_mutations (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id,id)
);
create index entries_date_idx on public.entries(user_id,date desc);
create index journal_account_idx on public.journal_lines(user_id,account_id);
create index entries_debt_idx on public.entries(user_id,debt_id);
create index entries_schedule_idx on public.entries(user_id,schedule_id,occurrence_date);

alter table public.workspaces enable row level security;
alter table public.accounts enable row level security;
alter table public.debts enable row level security;
alter table public.schedules enable row level security;
alter table public.entries enable row level security;
alter table public.journal_lines enable row level security;
alter table public.workspace_mutations enable row level security;
create policy own_workspace on public.workspaces for select to authenticated using ((select auth.uid()) = user_id);
create policy own_accounts on public.accounts for select to authenticated using ((select auth.uid()) = user_id);
create policy own_debts on public.debts for select to authenticated using ((select auth.uid()) = user_id);
create policy own_schedules on public.schedules for select to authenticated using ((select auth.uid()) = user_id);
create policy own_entries on public.entries for select to authenticated using ((select auth.uid()) = user_id);
create policy own_lines on public.journal_lines for select to authenticated using ((select auth.uid()) = user_id);
create policy own_mutations on public.workspace_mutations for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.workspaces, public.accounts, public.debts, public.schedules, public.entries, public.journal_lines, public.workspace_mutations from anon, authenticated;
grant select on public.workspaces, public.accounts, public.debts, public.schedules, public.entries, public.journal_lines, public.workspace_mutations to authenticated;

-- One SQL statement gives callers a consistent version and data snapshot.
create function public.read_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'version', coalesce((select version from public.workspaces where user_id = auth.uid()),0),
    'state', case when exists(select 1 from public.workspaces where user_id = auth.uid() and version > 0) then jsonb_build_object(
      'accounts', coalesce((select jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name,'type',type,'kind',kind,'archived',archived) order by code) from public.accounts where user_id = auth.uid()),'[]'::jsonb),
      'debts', coalesce((select jsonb_agg(jsonb_build_object('id',id,'person',person,'direction',direction,'dueDate',coalesce(due_date::text,''),'notes',notes)) from public.debts where user_id = auth.uid()),'[]'::jsonb),
      'schedules', coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'kind',kind,'amount',amount,'startDate',start_date::text,'endDate',coalesce(end_date::text,''),'frequency',frequency,'targetAccountId',target_account_id,'archived',archived)) from public.schedules where user_id = auth.uid()),'[]'::jsonb),
      'entries', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',e.id,'kind',e.kind,'date',e.date::text,'amount',e.amount,'description',e.description,'payee',e.payee,'accountId',e.account_id,'offsetAccountId',e.offset_account_id,'debtId',e.debt_id,'scheduleId',e.schedule_id,'occurrenceDate',e.occurrence_date::text,
        'lines', (select jsonb_agg(jsonb_build_object('accountId',l.account_id,'debit',l.debit,'credit',l.credit) order by l.ordinal) from public.journal_lines l where l.user_id = e.user_id and l.entry_id = e.id))) order by e.date,e.id) from public.entries e where e.user_id = auth.uid()),'[]'::jsonb)
    ) else null end
  ) where auth.uid() is not null;
$$;

-- All writes are owner-scoped and atomic. No direct table writes are granted.
-- A locked version prevents lost updates; mutation IDs make network retries safe.
create function public.commit_workspace(p_expected_version bigint, p_state jsonb, p_mutation_id uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  current_version bigint;
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  if p_mutation_id is null or p_expected_version is null then raise exception 'Missing mutation identity'; end if;
  if jsonb_typeof(p_state->'accounts') is distinct from 'array' or jsonb_typeof(p_state->'entries') is distinct from 'array' or jsonb_typeof(p_state->'debts') is distinct from 'array' or jsonb_typeof(p_state->'schedules') is distinct from 'array' then raise exception 'Invalid workspace'; end if;
  if jsonb_array_length(p_state->'accounts') > 1000 or jsonb_array_length(p_state->'entries') > 50000 then raise exception 'Workspace limit reached'; end if;
  insert into public.workspaces(user_id) values(owner_id) on conflict do nothing;
  select version into current_version from public.workspaces where user_id = owner_id for update;
  if exists(select 1 from public.workspace_mutations where user_id = owner_id and id = p_mutation_id) then return current_version; end if;
  if current_version <> p_expected_version then raise exception 'Your tracker changed in another tab'; end if;

  delete from public.journal_lines where user_id = owner_id;
  delete from public.entries where user_id = owner_id;
  delete from public.schedules where user_id = owner_id;
  delete from public.debts where user_id = owner_id;
  delete from public.accounts where user_id = owner_id;
  insert into public.accounts(user_id,id,code,name,type,kind,archived)
    select owner_id,(x->>'id')::uuid,x->>'code',x->>'name',x->>'type',x->>'kind',(x->>'archived')::boolean from jsonb_array_elements(p_state->'accounts') x;
  insert into public.debts(user_id,id,person,direction,due_date,notes)
    select owner_id,(x->>'id')::uuid,x->>'person',x->>'direction',nullif(x->>'dueDate','')::date,x->>'notes' from jsonb_array_elements(p_state->'debts') x;
  insert into public.schedules(user_id,id,name,kind,amount,start_date,end_date,frequency,target_account_id,archived)
    select owner_id,(x->>'id')::uuid,x->>'name',x->>'kind',(x->>'amount')::bigint,(x->>'startDate')::date,nullif(x->>'endDate','')::date,x->>'frequency',(x->>'targetAccountId')::uuid,(x->>'archived')::boolean from jsonb_array_elements(p_state->'schedules') x;
  insert into public.entries(user_id,id,kind,date,amount,description,payee,account_id,offset_account_id,debt_id,schedule_id,occurrence_date)
    select owner_id,(x->>'id')::uuid,x->>'kind',(x->>'date')::date,(x->>'amount')::bigint,x->>'description',x->>'payee',(x->>'accountId')::uuid,(x->>'offsetAccountId')::uuid,(x->>'debtId')::uuid,(x->>'scheduleId')::uuid,(x->>'occurrenceDate')::date from jsonb_array_elements(p_state->'entries') x;
  insert into public.journal_lines(user_id,entry_id,ordinal,account_id,debit,credit)
    select owner_id,(e->>'id')::uuid,(l.ordinality-1)::integer,(l.value->>'accountId')::uuid,(l.value->>'debit')::bigint,(l.value->>'credit')::bigint from jsonb_array_elements(p_state->'entries') e cross join lateral jsonb_array_elements(e->'lines') with ordinality l;
  if exists(
    select 1 from public.entries e left join public.journal_lines l on l.user_id=e.user_id and l.entry_id=e.id
    where e.user_id=owner_id group by e.id,e.amount
    having count(l.entry_id)<>2 or sum(l.debit)<>e.amount or sum(l.credit)<>e.amount or count(distinct l.account_id)<>2
  ) then raise exception 'Journal must contain two balanced lines for each transaction'; end if;
  if exists(select 1 from public.journal_lines l join public.entries e on e.user_id=l.user_id and e.id=l.entry_id where l.user_id=owner_id and l.account_id not in (e.account_id,e.offset_account_id)) then raise exception 'Journal account mismatch'; end if;
  if exists(select 1 from public.entries e join public.schedules s on s.user_id=e.user_id and s.id=e.schedule_id where e.user_id=owner_id group by e.schedule_id,e.occurrence_date,s.amount having sum(e.amount)>s.amount) then raise exception 'Schedule is overpaid'; end if;
  if exists(select 1 from public.entries where user_id=owner_id and debt_id is not null group by debt_id having sum(case when kind='repayment' then -amount else amount end)<0) then raise exception 'Owing is overpaid'; end if;
  update public.workspaces set version=current_version+1 where user_id=owner_id;
  insert into public.workspace_mutations(user_id,id) values(owner_id,p_mutation_id);
  return current_version+1;
end;
$$;
revoke all on function public.read_workspace() from public, anon;
revoke all on function public.commit_workspace(bigint,jsonb,uuid) from public, anon;
grant execute on function public.read_workspace() to authenticated;
grant execute on function public.commit_workspace(bigint,jsonb,uuid) to authenticated;
commit;
