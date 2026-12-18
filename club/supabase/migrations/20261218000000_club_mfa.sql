-- Club Lusitana · segunda migración: segundo factor (MFA) exigido por el servidor.
--
-- Qué hace
--   · Si una cuenta del personal tiene un factor TOTP verificado, el servidor solo la trata como
--     personal cuando la sesión es de nivel aal2 (contraseña + código). Con solo la contraseña (aal1)
--     deja de poder sumar sellos, canjear, buscar clientes ni ver ajustes.
--   · Además existe el interruptor club.config.mfa_required (apagado por defecto). Cuando se enciende,
--     TODA cuenta del personal debe tener MFA verificado; sin él no actúa hasta inscribirlo.
--     Se enciende solo por SQL (no desde la interfaz), después de que el personal haya inscrito su factor:
--         update club.config set mfa_required = true;
--   · club_whoami() sigue respondiendo con aal1 (la interfaz necesita saber qué paso pedir) y añade 'mfa':
--         'ok' | 'needs_verify' (pedir el código) | 'needs_enroll' (inscribir el factor) | 'off'.
--
-- Qué NO cambia: las tablas, las reglas de sellos y canjes, la protección contra comprobantes duplicados
-- ni los permisos de los clientes. Se aplica sobre 20261213000000_club_lusitana.sql.

alter table club.config add column if not exists mfa_required boolean not null default false;

/* Estado del segundo factor de la sesión actual (no mira si es personal). */
create or replace function club.mfa_state() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'ok'
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then 'needs_verify'
    when (select c.mfa_required from club.config c) then 'needs_enroll'
    else 'off'
  end;
$$;

/* Personal activo Y con el segundo factor al día. */
create or replace function club.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active)
     and club.mfa_state() in ('ok', 'off');
$$;

create or replace function club.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active and s.role = 'admin')
     and club.mfa_state() in ('ok', 'off');
$$;

/* La interfaz necesita saber que la cuenta ES del personal aunque aún le falte el código. */
create or replace function public.club_whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
      'staff', club.mfa_state() in ('ok', 'off'),
      'admin', s.role = 'admin' and club.mfa_state() in ('ok', 'off'),
      'name', s.name,
      'mfa', club.mfa_state())
    from club.staff s where s.uid = auth.uid() and s.active),
    jsonb_build_object('staff', false, 'admin', false, 'mfa', 'off'));
$$;

revoke all on function club.mfa_state() from public, anon, authenticated;
revoke all on function public.club_whoami() from public, anon;
grant execute on function public.club_whoami() to authenticated;

/* Defensa adicional: las funciones internas del esquema club no deben ser ejecutables por nadie
   salvo el propietario (hoy ya son inalcanzables porque los roles de la API no tienen acceso al
   esquema; así sigue siendo así aunque algún día se expusiera por error). Las funciones públicas
   club_* que llaman a estas se ejecutan con los permisos de su propietario y no se ven afectadas. */
revoke all on all functions in schema club from public, anon, authenticated;
alter default privileges in schema club revoke execute on functions from public, anon, authenticated;
