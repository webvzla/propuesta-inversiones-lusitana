-- Comprobación de permisos del Club. Solo LEE: no cambia nada. Se ejecuta después de CADA migración nueva
-- (SQL Editor del proyecto, o execute_sql). Devuelve una fila por cada problema; sin filas = todo en orden.
--
-- Por qué existe: en Postgres, toda función nueva nace ejecutable por PUBLIC (y en Supabase, además, por anon y
-- authenticated si está en `public`). `alter default privileges in schema club revoke …` NO lo evita: un permiso
-- por defecto de un esquema solo puede añadir, no quitar, a los permisos por defecto globales. La defensa es
-- revocar a mano en cada migración (ver supabase/plantilla-migracion.sql) y comprobarlo con este archivo.

with problemas as (
  -- 1. funciones internas del esquema club ejecutables desde la API
  select 'FUNCION_INTERNA_ABIERTA' as problema, p.oid::regprocedure::text as objeto
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'club'
    and (has_function_privilege('public', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
  union all
  -- 2. funciones club_* de public: anon solo puede ejecutar club_get_config; PUBLIC ninguna
  select 'API_ABIERTA_A_VISITANTES', p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'club\_%' and p.proname <> 'club_get_config' and has_function_privilege('anon', p.oid, 'execute')
  union all
  select 'API_ABIERTA_A_PUBLIC', p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'club\_%' and has_function_privilege('public', p.oid, 'execute')
  union all
  -- 3. toda función del Club (internas y de la API) debe ser SECURITY DEFINER las de la API y fijar search_path
  select 'SIN_SEARCH_PATH_FIJO', p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname = 'club' or (n.nspname = 'public' and p.proname like 'club\_%'))
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c ~ '^search_path=("")?$')
  union all
  select 'API_SIN_SECURITY_DEFINER', p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'club\_%' and not p.prosecdef
  union all
  -- 4. tablas del Club: RLS activa y sin ningún permiso para la API
  select 'TABLA_SIN_RLS', c.oid::regclass::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'club' and c.relkind in ('r', 'p') and not c.relrowsecurity
  union all
  select 'TABLA_CON_PERMISOS_PARA_LA_API', c.oid::regclass::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'club' and c.relkind in ('r', 'p', 'v', 'm', 'S')
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete') or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')
         or has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))
  union all
  select 'ESQUEMA_CLUB_ACCESIBLE', 'club'
  where has_schema_privilege('anon', 'club', 'usage') or has_schema_privilege('authenticated', 'club', 'usage')
  union all
  -- 5. el Club no debe crear nada más en public que funciones club_*
  select 'OBJETO_AJENO_EN_PUBLIC', c.oid::regclass::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') and c.relname like 'club\_%'
)
select * from problemas order by 1, 2;
