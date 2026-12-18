# Copia de seguridad antes de aplicar `20261218000000_club_mfa.sql`

Tomada de solo lectura del proyecto **Club lusitana** (`asnzoseboxzazxsutrad`, us-east-1, Postgres 17.12) el 2026-12-18,
antes de aplicar la migración. Para volver atrás: `20261218000000_club_mfa.rollback.sql` (probada en local contra una base real).

## Funciones que cambia la migración (definición original)
```sql
-- club.is_staff()
select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active);
-- club.is_admin()
select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active and s.role = 'admin');
-- public.club_whoami()
select coalesce((
  select jsonb_build_object('staff', true, 'admin', s.role = 'admin', 'name', s.name)
  from club.staff s where s.uid = auth.uid() and s.active),
  jsonb_build_object('staff', false, 'admin', false));
```
Las tres: `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''`.

## Configuración (`club.config`, una fila)
`habituales_goal 10 · mecanicos_goal 5 · gift_qty 5 · ticket_habituales optional · ticket_mecanicos required · use_series false`
Columnas antes: `id, habituales_goal, mecanicos_goal, gift_qty, ticket_habituales, ticket_mecanicos, use_series, updated_at, updated_by`.
La migración solo **añade** `mfa_required boolean not null default false`.

## Permisos de ejecución antes
- 15 funciones internas de `club` (todas salvo `add_staff` y `deactivate_staff`): permiso por defecto (PUBLIC), sin acceso real porque `anon`/`authenticated` no tienen `USAGE` sobre el esquema `club`.
- `club.add_staff`, `club.deactivate_staff`: solo `postgres`.
- `public.club_get_config`: `postgres`, `anon`, `authenticated`. Las otras 12 `public.club_*`: `postgres`, `authenticated`.
- Sin permisos por defecto propios en el esquema `club`.

## Datos antes (para comparar después)
1 cliente · 1 movimiento · 0 comprobantes · 1 persona activa del personal · 0 factores MFA · 36 productos del catálogo.
