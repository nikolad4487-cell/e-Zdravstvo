begin;

create function public.set_doctor_clinic(
  doctor_id uuid, clinic_id uuid, expected_clinic_id uuid
) returns void language plpgsql security definer set search_path='' as $$
declare
  doctor public.doctors;
begin
  select * into doctor from public.doctors where id=doctor_id for update;
  if not found or not private.hospital_admin(doctor.institution_id) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if doctor.clinic_id is distinct from expected_clinic_id then
    if doctor.clinic_id is not distinct from clinic_id then return; end if;
    raise exception 'Dodjela ambulanti je promijenjena. Osvježite popis.' using errcode='40001';
  end if;
  if clinic_id is not null then
    if not doctor.active or not exists (
      select 1 from public.user_roles r
      join public.institution_users m using (user_id,institution_id)
      where r.user_id=doctor.user_id and r.institution_id=doctor.institution_id
        and r.role='DOCTOR' and m.active
    ) then
      raise exception 'Liječnik mora imati aktivnu ulogu u ustanovi.';
    end if;
    perform 1 from public.clinics c
    where c.id=set_doctor_clinic.clinic_id and c.institution_id=doctor.institution_id and c.active
    for share;
    if not found then raise exception 'Ambulanta nije dostupna u ovoj ustanovi.'; end if;
  end if;
  if doctor.clinic_id is distinct from clinic_id then
    update public.doctors set clinic_id=set_doctor_clinic.clinic_id where id=doctor.id;
    perform private.audit_event(
      case when clinic_id is null then 'DOCTOR_CLINIC_REMOVED' else 'DOCTOR_CLINIC_ASSIGNED' end,
      'doctors',doctor.id
    );
  end if;
end $$;

create or replace function public.save_doctor_identity(doctor_id uuid,data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  doctor public.doctors;
begin
  select * into doctor from public.doctors where id=doctor_id for update;
  if not found or not private.hospital_admin(doctor.institution_id) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if length(trim(coalesce(data->>'display_name','')))<3 then
    raise exception 'Doctor name required';
  end if;
  if data ? 'clinic_id' then
    perform public.set_doctor_clinic(doctor.id,nullif(data->>'clinic_id','')::uuid,doctor.clinic_id);
  end if;
  update public.doctors
  set display_name=left(trim(data->>'display_name'),200),
      doctor_code=trim(coalesce(data->>'doctor_code','')),
      specialty=left(coalesce(data->>'specialty',doctor.specialty),200)
  where id=doctor.id;
end $$;

create function private.on_doctor_role_revoked()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  revoked_doctor_id uuid;
begin
  update public.doctors d set active=false,clinic_id=null
  where d.user_id=old.user_id and d.institution_id=old.institution_id
  returning d.id into revoked_doctor_id;

  update public.hospital_services s set active=false,updated_at=now()
  where s.doctor_id=revoked_doctor_id and s.institution_id=old.institution_id and s.active;

  perform private.audit_event('DOCTOR_ROLE_REVOKED','user_roles',old.id);
  return old;
end $$;

create trigger doctor_role_revoked after delete on public.user_roles
for each row when (old.role='DOCTOR') execute function private.on_doctor_role_revoked();

create function public.revoke_institution_doctor(target_user uuid, target_institution uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  assignment uuid;
begin
  if target_institution is null or not private.hospital_admin(target_institution) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  select r.id into assignment from public.user_roles r
  where r.user_id=target_user and r.institution_id=target_institution and r.role='DOCTOR'
  for update;
  if found then perform public.revoke_role(assignment); end if;
end $$;

create or replace function public.register_doctor(target_user uuid,institution_id uuid,specialty text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  result uuid;
begin
  if not private.hospital_admin(institution_id) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  perform 1 from public.user_roles r
  join public.institution_users m using (user_id,institution_id)
  where r.user_id=target_user and r.institution_id=register_doctor.institution_id
    and r.role='DOCTOR' and m.active
  for key share of r;
  if not found then raise exception 'Active doctor role required'; end if;

  insert into public.doctors(user_id,institution_id,display_name,specialty,created_by)
  select p.id,institution_id,'dr. '||p.first_name||' '||p.last_name,left(specialty,200),auth.uid()
  from public.profiles p where p.id=target_user
  on conflict on constraint doctors_user_id_institution_id_key
  do update set specialty=excluded.specialty,active=true
  returning id into result;
  return result;
end $$;

revoke all on function private.on_doctor_role_revoked() from public,anon,authenticated;
revoke all on function public.set_doctor_clinic(uuid,uuid,uuid),public.revoke_institution_doctor(uuid,uuid) from public,anon;
grant execute on function public.set_doctor_clinic(uuid,uuid,uuid),public.revoke_institution_doctor(uuid,uuid) to authenticated;

commit;
