begin;

create table private.skolehr_patient_links (
  source_id uuid primary key,
  patient_id uuid not null unique references public.patients(id)
);
revoke all on private.skolehr_patient_links from public,anon,authenticated,service_role;

create function private.can_import_to_school_doctor(candidate uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.doctors d
    join public.institution_users m on m.user_id=d.user_id and m.institution_id=d.institution_id
    join public.user_roles r on r.user_id=d.user_id and r.institution_id=d.institution_id and r.role='DOCTOR'
    join public.institutions i on i.id=d.institution_id
    left join public.clinics c on c.id=d.clinic_id and c.active
    where d.id=candidate and d.active and m.active and i.active and i.archived_at is null
      and (lower(d.specialty) like '%školsk%' or lower(c.name) like '%školsk%')
      and private.hospital_admin(d.institution_id)
  )
$$;

create function public.skolehr_import_doctors(target_institution uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.id,'name',d.display_name,'institution',i.name,'clinic',c.name
  ) order by d.display_name,d.id),'[]'::jsonb)
  from public.doctors d
  join public.institutions i on i.id=d.institution_id
  left join public.clinics c on c.id=d.clinic_id and c.active
  where d.institution_id=target_institution and private.can_import_to_school_doctor(d.id)
$$;

create function public.import_skolehr_students(actor_id uuid,target_institution uuid,doctor_id uuid,students jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
<<roster>>
declare
  student jsonb;
  patient uuid;
  source_id uuid;
  first_name text;
  last_name text;
  birth_date date;
  row_index integer := 0;
  created_count integer := 0;
  linked_count integer := 0;
  seen uuid[] := '{}';
begin
  if actor_id is null then raise exception 'Forbidden' using errcode='42501'; end if;
  perform set_config('request.jwt.claim.sub',actor_id::text,true);
  perform 1 from public.doctors d where d.id=doctor_id and d.institution_id=target_institution for update;
  if not found or not private.can_import_to_school_doctor(doctor_id) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if jsonb_typeof(students) is distinct from 'array' then
    raise exception 'Neispravan popis učenika.';
  end if;
  if jsonb_array_length(students) not between 1 and 200 then
    raise exception 'Popis mora sadržavati od 1 do 200 učenika.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('skolehr-student-import',0));
  for student in select value from jsonb_array_elements(students) loop
    row_index := row_index+1;
    source_id := (student->>'id')::uuid;
    first_name := trim(student->>'first_name');
    last_name := trim(student->>'last_name');
    birth_date := (student->>'birth_date')::date;
    if source_id is null or source_id=any(seen)
       or coalesce(length(first_name),0) not between 1 and 100
       or coalesce(length(last_name),0) not between 1 and 100
       or birth_date is null or birth_date not between date '1900-01-01' and current_date then
      raise exception 'Učenik %: podaci nedostaju, nisu valjani ili je učenik naveden više puta.', row_index;
    end if;
    seen := array_append(seen,source_id);
    select l.patient_id into patient from private.skolehr_patient_links l
    where l.source_id=roster.source_id;

    if found then
      perform 1 from public.patients p where p.id=patient and p.institution_id=target_institution
        and p.archived_at is null and p.birth_date=roster.birth_date for update;
      if not found then
        raise exception 'Učenik %: postojeću vezu s kartonom treba provjeriti.', row_index;
      end if;
    else
      if exists (
        select 1 from public.patients p where p.institution_id=target_institution
        and lower(p.first_name)=lower(roster.first_name)
        and lower(p.last_name)=lower(roster.last_name)
        and p.birth_date=roster.birth_date
      ) then
        raise exception 'Učenik %: postoji karton s istim podacima. Provjerite ga u Skrbnim timovima.', row_index;
      end if;
      insert into public.patients(institution_id,first_name,last_name,birth_date,sex,created_by)
      values(target_institution,first_name,last_name,birth_date,'UNKNOWN',auth.uid()) returning id into patient;
      insert into public.medical_records(patient_id,created_by) values(patient,auth.uid());
      insert into private.skolehr_patient_links(source_id,patient_id) values(source_id,patient);
      created_count := created_count+1;
    end if;

    if not exists (
      select 1 from public.patient_doctors pd where pd.patient_id=patient
        and pd.doctor_id=import_skolehr_students.doctor_id and pd.revoked_at is null
    ) then
      perform public.set_patient_care(patient,'DOCTOR',doctor_id,true,false,'Prijenos popisa učenika iz e-Dnevnika');
      linked_count := linked_count+1;
    end if;
  end loop;

  perform private.audit_event('SKOLEHR_STUDENTS_IMPORTED','doctors',doctor_id);
  return jsonb_build_object('created',created_count,'linked',linked_count);
end $$;

revoke all on function private.can_import_to_school_doctor(uuid) from public,anon,authenticated;
revoke all on function public.skolehr_import_doctors(uuid) from public,anon;
grant execute on function public.skolehr_import_doctors(uuid) to authenticated;
revoke all on function public.import_skolehr_students(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.import_skolehr_students(uuid,uuid,uuid,jsonb) to service_role;

commit;
