-- Plantilla para migraciones futuras del Club. Copia, renombra (AAAAMMDDHHMMSS_descripcion.sql) y rellena.
-- Reglas que NO se negocian (las comprueba test/db/security.test.mjs y supabase/checks/club_permisos.sql):
--   1. Toda función del Club lleva `set search_path = ''` y usa nombres completos (club.x, public.x, auth.x).
--   2. Las funciones de la API (public.club_*) son SECURITY DEFINER, validan quién llama (club.require_staff() /
--      club.require_admin() / auth.uid()) y se conceden SOLO a `authenticated` (a `anon` solo si es pública de verdad).
--   3. Las funciones internas (esquema club) no se conceden a nadie: hay que REVOCAR el permiso por defecto.
--   4. Toda tabla nueva del esquema club: `enable row level security`, sin políticas y sin permisos para la API.
--   5. No se toca nada del catálogo (public.catalogo_*) ni de storage.

-- ── función interna ────────────────────────────────────────────────────────────
-- create function club.mi_ayuda(p_x text) returns text
-- language sql stable security definer set search_path = '' as $$ select p_x $$;
-- revoke all on function club.mi_ayuda(text) from public, anon, authenticated;   -- ← OBLIGATORIO: nace abierta

-- ── función de la API ──────────────────────────────────────────────────────────
-- create function public.club_mi_accion(p_code text) returns jsonb
-- language plpgsql volatile security definer set search_path = '' as $$
-- begin
--   perform club.require_staff();
--   ...
-- end $$;
-- revoke all on function public.club_mi_accion(text) from public, anon;            -- ← OBLIGATORIO
-- grant execute on function public.club_mi_accion(text) to authenticated;

-- ── tabla nueva ────────────────────────────────────────────────────────────────
-- create table club.mi_tabla (...);
-- alter table club.mi_tabla enable row level security;
-- revoke all on table club.mi_tabla from public, anon, authenticated;

-- Al terminar: ejecutar supabase/checks/club_permisos.sql en el proyecto. Sin filas = en orden.
