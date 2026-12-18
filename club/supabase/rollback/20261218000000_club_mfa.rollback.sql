-- REVERSIÓN de 20261218000000_club_mfa.sql. Devuelve el Club al estado de 20261213000000_club_lusitana.sql.
--
-- Cuándo usarla: si tras aplicar la migración de MFA algo falla y no se puede arreglar al momento.
-- Qué hace:
--   1. Restaura is_staff(), is_admin() y club_whoami() tal como estaban (copia tomada del proyecto real
--      antes de aplicar la migración; ver supabase/rollback/BACKUP-antes-de-mfa.md).
--   2. Vuelve a dar a las funciones internas del esquema club el permiso por defecto (PUBLIC), con
--      add_staff() y deactivate_staff() cerradas como estaban.
--   3. Elimina club.mfa_state() y la columna club.config.mfa_required.
-- Qué NO toca: clientes, sellos, canjes, comprobantes, personal, catálogo ni los factores de MFA que
--   alguien ya haya inscrito en Supabase Auth (quedan guardados pero el servidor deja de exigirlos).
-- ATENCIÓN: tras la reversión el personal vuelve a entrar con la contraseña sola, aunque tenga MFA inscrito.
--
-- Cómo se ejecuta: SQL Editor del proyecto, o apply_migration con el nombre «club_mfa_rollback».

create or replace function club.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active);
$$;

create or replace function club.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active and s.role = 'admin');
$$;

create or replace function public.club_whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('staff', true, 'admin', s.role = 'admin', 'name', s.name)
    from club.staff s where s.uid = auth.uid() and s.active),
    jsonb_build_object('staff', false, 'admin', false));
$$;

-- permisos de ejecución de las funciones internas, como estaban antes de la migración de MFA
grant execute on all functions in schema club to public;
revoke execute on function club.add_staff(text, text, text), club.deactivate_staff(text) from public, anon, authenticated;
revoke all on function public.club_whoami() from public, anon;
grant execute on function public.club_whoami() to authenticated;

drop function if exists club.mfa_state();
alter table club.config drop column if exists mfa_required;
