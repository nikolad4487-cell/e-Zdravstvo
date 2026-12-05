begin;

create function private.laboratory_referral_details(data jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 codes jsonb := data->'laboratory_test_codes';
 tests jsonb;
 distinct_count integer;
begin
 if data->>'referral_type' is distinct from 'LABORATORY'
    or nullif(data->>'examination_code','') is not null
    or nullif(data->>'visit_code','') is not null then
  raise exception 'Laboratory tests require a laboratory referral';
 end if;
 if jsonb_typeof(codes) is distinct from 'array' then
  raise exception 'Invalid laboratory test selection';
 end if;
 if jsonb_array_length(codes)=0 then
  raise exception 'Select at least one laboratory test';
 end if;

 select jsonb_agg(jsonb_build_object('code',c.code,'name',c.name) order by selected.position),
        count(distinct c.code)
 into tests, distinct_count
 from jsonb_array_elements(codes) with ordinality as selected(code,position)
 join public.medical_codes c
   on c.list_id='2.2.30' and to_jsonb(c.code)=selected.code;

 if distinct_count<>jsonb_array_length(codes) then
  raise exception 'Laboratory test codes must be valid and unique';
 end if;
 return jsonb_build_object('specialty','Laboratorij','laboratory_tests',tests);
end $$;
revoke all on function private.laboratory_referral_details(jsonb) from public,anon,authenticated;

do $$
declare
 definition text := pg_get_functiondef('public.issue_document(uuid,text,jsonb,uuid)'::regprocedure);
 anchor text := ' elsif document_kind=''SCHOOL_EXCUSE'' then';
begin
 if strpos(definition,anchor)=0 then
  raise exception 'Unexpected issue_document definition';
 end if;
 execute replace(definition,anchor,
  ' if data ? ''laboratory_test_codes'' then details:=details||private.laboratory_referral_details(data);end if;'
  || chr(10) || anchor);
end $$;

create or replace function private.referral_code_print_snapshot()
returns trigger language plpgsql security definer set search_path='' as $$
declare details jsonb;
begin
 if new.payload->>'kind'='REFERRAL' then
  select payload->'details' into details from public.documents where id=new.document_id;
  new.payload:=jsonb_set(new.payload,'{layoutVersion}','4'::jsonb);
  new.payload:=jsonb_set(new.payload,'{layout}',coalesce(new.payload->'layout','{}')||jsonb_strip_nulls(jsonb_build_object(
    'referralCode',details->>'referral_code','referralCodeName',details->>'referral_code_name',
    'examinationCode',details->>'examination_code','examinationName',details->>'examination_name',
    'visitCode',details->>'visit_code','visitName',details->>'visit_name',
    'referralTests',details->'laboratory_tests')));
  if details ? 'laboratory_tests' then
   new.payload:=jsonb_set(new.payload,'{title}',to_jsonb('Laboratorijska uputnica'::text));
  end if;
 end if;
 return new;
end $$;

commit;
