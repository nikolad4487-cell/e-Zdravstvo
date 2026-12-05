begin;

alter table public.doctors add column clinic_assigned_at timestamptz;

create function private.record_doctor_clinic_assignment()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' or new.clinic_id is distinct from old.clinic_id then
    new.clinic_assigned_at := case when new.clinic_id is not null then clock_timestamp() end;
  end if;
  return new;
end $$;

create trigger doctor_clinic_assignment_time
before insert or update of clinic_id on public.doctors
for each row execute function private.record_doctor_clinic_assignment();

revoke all on function private.record_doctor_clinic_assignment() from public,anon,authenticated;

create function public.doctor_workspace()
returns text language sql stable security definer set search_path='' as $$
  select case when c.id is null then i.name else i.name || ' (' || c.name || ')' end
  from public.doctors d
  join public.institutions i on i.id=d.institution_id
  left join public.clinics c on c.id=d.clinic_id and c.institution_id=i.id and c.active
  where d.user_id=auth.uid() and d.active and private.has_role('DOCTOR',d.institution_id)
  order by (c.id is not null) desc, d.clinic_assigned_at desc nulls last, d.updated_at desc, d.id
  limit 1
$$;

revoke all on function public.doctor_workspace() from public,anon;
grant execute on function public.doctor_workspace() to authenticated;

commit;
