begin;

alter table public.user_profiles
  add column if not exists is_active boolean not null default true,
  add column if not exists deactivated_at timestamptz,
  add column if not exists deactivated_by uuid references auth.users(id) on delete set null,
  -- Mantiene la licencia reservada y evita otra transición mientras responde Auth.
  add column if not exists activation_change_started_at timestamptz;

CREATE OR REPLACE FUNCTION "public"."enforce_user_limits"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_max_doctors    int;
  v_max_assistants int;
  v_count          int;
  v_reserved       int;
begin
  if not coalesce(new.is_active, true) then
    return new;
  end if;
  if tg_op = 'UPDATE' and coalesce(old.is_active, true) then
    return new;
  end if;

  -- Serializa altas y reactivaciones de la misma clínica.
  perform pg_advisory_xact_lock(hashtextextended(new.clinic_id::text, 0));

  select coalesce(c.max_doctors_override,    p.max_doctors),
         coalesce(c.max_assistants_override, p.max_assistants)
    into v_max_doctors, v_max_assistants
  from clinics c
  join plans p on p.code = c.plan_code
  where c.id = new.clinic_id;

  if v_max_doctors is null then
    return new;
  end if;

  -- Una baja en curso reserva su plaza hasta que Auth confirma el bloqueo.
  -- Así se puede revertir si el bloqueo falla, incluso si hay otra alta concurrente.
  if new.role = 'DOCTOR' then
    select count(*) filter (where coalesce(is_active, true)),
           count(*) filter (where not is_active and activation_change_started_at is not null)
      into v_count, v_reserved from user_profiles where clinic_id = new.clinic_id and role = 'DOCTOR'
      and id is distinct from new.id;
    if v_count + v_reserved >= v_max_doctors then
      raise exception 'Límite de médicos alcanzado (máx %).', v_max_doctors;
    end if;
  elsif new.role in ('ASSISTANT', 'NURSE') then
    select count(*) filter (where coalesce(is_active, true)),
           count(*) filter (where not is_active and activation_change_started_at is not null)
      into v_count, v_reserved from user_profiles where clinic_id = new.clinic_id and role in ('ASSISTANT', 'NURSE')
      and id is distinct from new.id;
    if v_count + v_reserved >= v_max_assistants then
      raise exception 'Límite de asistentes alcanzado (máx %).', v_max_assistants;
    end if;
  end if;

  return new;
end;
$$;

create or replace trigger trg_enforce_user_limits
  before insert or update of is_active on public.user_profiles
  for each row execute function public.enforce_user_limits();

create or replace function public.guard_user_profile_changes() returns trigger
  language plpgsql
as $$
begin
  if (new.role         is distinct from old.role
   or new.is_org_admin is distinct from old.is_org_admin
   or new.clinic_id    is distinct from old.clinic_id
   or new.is_dentist   is distinct from old.is_dentist
   or new.is_active is distinct from old.is_active
   or new.deactivated_at is distinct from old.deactivated_at
   or (new.deactivated_by is distinct from old.deactivated_by and not (
     pg_trigger_depth() > 1 and new.deactivated_by is null and current_user = 'postgres'
   ))
   or new.activation_change_started_at is distinct from old.activation_change_started_at)
     and not public.is_org_admin_now()
     and current_user <> 'service_role' then
    raise exception 'No autorizado para modificar rol, permisos o clínica.';
  end if;
  return new;
end;
$$;

-- Se consulta por el usuario autenticado aun cuando RLS ya oculta su perfil.
create or replace function public.is_profile_deactivated() returns boolean
  language sql stable security definer
  set search_path to public
as $$
  select exists (
    select 1 from user_profiles where id = auth.uid() and (not is_active or activation_change_started_at is not null)
  );
$$;

revoke execute on function public.is_profile_deactivated() from public, anon;
grant execute on function public.is_profile_deactivated() to authenticated;

-- Las políticas que resuelven la clínica a partir del perfil del actor dejan de
-- dar acceso a la cuenta dada de baja, incluso con un token anterior.
create or replace function public.current_clinic_id() returns uuid
  language sql stable security definer
  set search_path to public
as $$
  select clinic_id from user_profiles where id = auth.uid() and is_active and activation_change_started_at is null;
$$;

create or replace function public.get_user_clinic() returns uuid
  language sql security definer
  set search_path to public
as $$
  select public.current_clinic_id();
$$;

-- Los reportes siguen leyendo los mismos registros históricos. RLS valida
-- al usuario que consulta, incluso si presenta un access token anterior.
alter function public.clinic_report(integer, date) security invoker;
alter function public.clinic_report_detail(text, integer, date) security invoker;

create or replace function public.is_platform_admin() returns boolean
  language sql stable security definer
  set search_path to public
as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
    and not public.is_profile_deactivated();
$$;

CREATE OR REPLACE FUNCTION "public"."admin_platform_summary"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'storage'
    AS $$
DECLARE result jsonb;
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  SELECT jsonb_build_object(
    'total_orgs',          (SELECT count(*) FROM clinics),
    'por_plan',            (SELECT jsonb_object_agg(plan_code, n)
                            FROM (SELECT plan_code, count(*) n FROM clinics GROUP BY plan_code) s),
    'total_medicos',       (SELECT count(*) FROM user_profiles WHERE role = 'DOCTOR' AND is_active),
    'total_asistentes',    (SELECT count(*) FROM user_profiles WHERE role IN ('ASSISTANT', 'NURSE') AND is_active),
    'total_pacientes',     (SELECT count(*) FROM patients),
    'almacenamiento_bytes',(SELECT coalesce(sum((metadata->>'size')::bigint), 0)
                            FROM storage.objects WHERE bucket_id = ANY (ARRAY['prescriptions','medical-studies','signatures']))
  ) INTO result;
  RETURN result;
END; $$;

CREATE OR REPLACE FUNCTION "public"."admin_tenant_overview"() RETURNS TABLE("clinic_id" "uuid", "clinic_name" "text", "plan_code" "text", "doctors" integer, "assistants" integer, "patients" integer, "storage_bytes" bigint, "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'storage'
    AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  RETURN QUERY
  SELECT c.id, c.name::text, c.plan_code::text,
    (SELECT count(*)::int FROM user_profiles u WHERE u.clinic_id = c.id AND u.role = 'DOCTOR' AND u.is_active),
    (SELECT count(*)::int FROM user_profiles u WHERE u.clinic_id = c.id AND u.role IN ('ASSISTANT', 'NURSE') AND u.is_active),
    (SELECT count(*)::int FROM patients p WHERE p.clinic_id = c.id),
    coalesce((SELECT sum((o.metadata->>'size')::bigint) FROM storage.objects o
              WHERE o.bucket_id = ANY (ARRAY['recetas','estudios','firmas'])
                AND (storage.foldername(o.name))[1] = c.id::text), 0)::bigint,
    c.created_at
  FROM clinics c ORDER BY c.created_at DESC;
END; $$;

-- El chequeo de la acción da el detalle de las citas. Este trigger cierra la
-- carrera con una cita o solicitud que se guarda al mismo tiempo que la baja.
create or replace function public.guard_member_deactivation() returns trigger
  language plpgsql
  set search_path to public
as $$
begin
  if old.role = 'ADMIN' or coalesce(old.is_org_admin, false) or old.id = auth.uid() then
    raise insufficient_privilege using message = 'No se puede dar de baja a este miembro.';
  end if;
  if exists (
    select 1 from appointments
    where clinic_id = old.clinic_id and doctor_id = old.id and scheduled_at >= now()
      and status in ('PENDING', 'CONFIRMED', 'WAITING', 'IN_PROGRESS', 'PENDING_REVIEW')
  ) or exists (
    select 1 from booking_requests
    where clinic_id = old.clinic_id and doctor_id = old.id and status = 'PENDING'
  ) then
    raise exception 'MEMBER_HAS_PENDING_WORK';
  end if;
  return new;
end;
$$;

create or replace trigger trg_guard_member_deactivation
  before update of is_active on public.user_profiles
  for each row when (old.is_active and not new.is_active)
  execute function public.guard_member_deactivation();

create or replace function public.guard_active_assignee() returns trigger
  language plpgsql security definer
  set search_path to public
as $$
begin
  if tg_table_name = 'appointments' then
    if tg_op = 'UPDATE' and new.doctor_id = old.doctor_id
      and (new.scheduled_at < now() or new.status not in ('PENDING', 'CONFIRMED', 'WAITING', 'IN_PROGRESS', 'PENDING_REVIEW')) then
      return new;
    end if;
  elsif new.status <> 'PENDING' then
    return new;
  end if;

  perform 1 from user_profiles
    where id = new.doctor_id and clinic_id = new.clinic_id and is_active and activation_change_started_at is null
    for share;
  if not found then
    raise exception 'DOCTOR_INACTIVE';
  end if;
  return new;
end;
$$;

create or replace trigger trg_appointments_active_assignee
  before insert or update of doctor_id, scheduled_at, status on public.appointments
  for each row execute function public.guard_active_assignee();

create or replace trigger trg_booking_requests_active_assignee
  before insert or update of doctor_id, status on public.booking_requests
  for each row execute function public.guard_active_assignee();

commit;
