begin;

alter table public.app_state enable row level security;

create policy gestor_block_direct_oauth
on public.app_state
as restrictive
for all
to authenticated
using ((select auth.jwt()->>'client_id') is null)
with check ((select auth.jwt()->>'client_id') is null);

create or replace function public.gestor_chatgpt_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', item->'id',
        'name', item->'name',
        'status', item->'status',
        'modality', item->'modality',
        'routine', item->'routine'
      ))
      from jsonb_array_elements(coalesce(nullif(s.data::jsonb->'students', 'null'::jsonb), '[]'::jsonb)) as items(item)
    ), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', item->'id',
        'studentId', item->'studentId',
        'date', item->'date',
        'time', item->'time',
        'status', item->'status',
        'title', item->'title',
        'type', item->'type',
        'previousSlots', item->'previousSlots',
        'routineRescheduleId', item->'routineRescheduleId'
      ))
      from jsonb_array_elements(coalesce(nullif(s.data::jsonb->'appointments', 'null'::jsonb), '[]'::jsonb)) as items(item)
      where item->>'date' = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
         or exists (
           select 1
           from jsonb_array_elements(coalesce(nullif(item->'previousSlots', 'null'::jsonb), '[]'::jsonb)) as slots(slot)
           where slot->>'date' = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
         )
    ), '[]'::jsonb),
    'routineExceptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', item->'id',
        'studentId', item->'studentId',
        'originalDate', item->'originalDate',
        'originalTime', item->'originalTime',
        'action', item->'action'
      ))
      from jsonb_array_elements(coalesce(nullif(s.data::jsonb->'routineExceptions', 'null'::jsonb), '[]'::jsonb)) as items(item)
      where item->>'originalDate' = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
    ), '[]'::jsonb),
    'dues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studentId', item->'studentId',
        'month', item->'month',
        'status', item->'status',
        'dueDate', item->'dueDate',
        'amount', item->'amount'
      ))
      from jsonb_array_elements(coalesce(nullif(s.data::jsonb->'dues', 'null'::jsonb), '[]'::jsonb)) as items(item)
      where item->>'month' = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')
    ), '[]'::jsonb)
  )
  from public.app_state as s
  where s.user_id = (select auth.uid())
    and (select auth.jwt()->>'client_id') = '931a2f0c-ca70-468a-a018-49cc583f5874'
$$;

revoke all on function public.gestor_chatgpt_state() from public, anon, authenticated;
grant execute on function public.gestor_chatgpt_state() to authenticated;
notify pgrst, 'reload schema';

commit;
