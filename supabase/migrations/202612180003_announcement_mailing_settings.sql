-- Mailing details are populated privately in the project dashboard.
create table if not exists public.kha_announcement_settings (
  id boolean primary key default true check (id),
  mailing_address text not null
);
alter table public.kha_announcement_settings enable row level security;
revoke all on public.kha_announcement_settings from public, anon, authenticated;

create or replace function public.kha_announcement_mailing_address()
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.kha_has_admin_permission('families.manage'), false) then
    raise exception 'Access denied';
  end if;
  return (select mailing_address from public.kha_announcement_settings where id = true);
end;
$$;
revoke all on function public.kha_announcement_mailing_address() from public, anon;
grant execute on function public.kha_announcement_mailing_address() to authenticated;
