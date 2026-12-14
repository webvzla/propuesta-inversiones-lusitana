-- Club de Talleres Lusitana · base de datos compartida (Supabase / Postgres).
--
-- Cómo está pensado:
--  * Las tablas viven en el esquema `club`, que Supabase NO expone por la API, y además tienen
--    RLS activada sin políticas: nadie las lee ni las escribe directamente desde fuera.
--  * Todo pasa por funciones `public.club_*` (SECURITY DEFINER) que comprueban en el servidor
--    quién llama: personal con cuenta, dueño de una tarjeta o nadie.
--  * Los movimientos solo se añaden. Un identificador por acción (`id`) es único por tarjeta:
--    repetir una acción devuelve lo mismo sin duplicar sellos ni canjes.
--  * Las reglas (Habituales 10, Mecánicos 5 + canje en la sexta compra válida) están aquí y en
--    js/core.js; las pruebas comprueban que ambas dan el mismo resultado.
--
-- Requisitos del proyecto Supabase: Auth con email+contraseña (personal) y «Anonymous sign-ins»
-- activado (clientes). Ver docs/BACKEND.md.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;   -- para la restricción de exclusión de comprobantes

create schema if not exists club;
revoke all on schema club from public;

/* ------------------------------------------------------------------ tablas */

create table club.staff (
  uid        uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 2 and 60),
  role       text not null default 'staff' check (role in ('staff', 'admin')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table club.customers (
  code            text primary key
                  check (code ~ '^LUS-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$'),
  name            text not null check (char_length(btrim(name)) between 2 and 80),
  business        text not null check (char_length(btrim(business)) between 2 and 80),
  phone           text not null,                 -- como lo escribió (para mostrar y para el enlace de WhatsApp)
  phone_key       text not null unique,          -- forma canónica (solo dígitos, con código de país)
  consent_at      timestamptz not null,
  created_at      timestamptz not null default now(),
  mechanic_active boolean not null default false,
  mechanic_since  timestamptz
);

-- Qué sesiones (teléfonos) pueden ver cada tarjeta. Conocer el código NO da acceso.
create table club.devices (
  uid       uuid not null references auth.users (id) on delete cascade,
  code      text not null references club.customers (code) on delete cascade,
  linked_at timestamptz not null default now(),
  via       text not null check (via in ('signup', 'recovery')),
  primary key (uid, code)
);

create table club.events (
  code              text not null references club.customers (code) on delete cascade,
  id                text not null check (id ~ '^[A-Za-z0-9_-]{8,64}$'),   -- opId: único por tarjeta
  seq               bigint generated always as identity,
  program           text not null check (program in ('habituales', 'mecanicos')),
  type              text not null check (type in ('purchase', 'redeem', 'void', 'access')),
  ts                timestamptz not null default now(),                    -- la hora la pone el servidor
  note              text not null default '' check (char_length(note) <= 80),
  staff_uid         uuid,
  staff_name        text not null default '',
  valid             boolean,
  voids             text,                                                  -- id del movimiento anulado
  after_stamps      integer check (after_stamps >= 0),
  goal              integer,
  consumed_purchase boolean not null default false,
  gift_qty          integer,
  gift_ref          text,
  gift_label        text,
  active            boolean,
  ticket            text,                                                  -- comprobante normalizado (compras y canje con compra)
  series            text not null default '',                              -- serie o caja, si Lusitana las usa
  primary key (code, id)
);
create index events_code_seq on club.events (code, seq);
create index events_recent on club.events (seq desc);

create table club.config (
  id              boolean primary key default true check (id),             -- una sola fila
  habituales_goal integer not null default 10 check (habituales_goal between 2 and 20),
  mecanicos_goal  integer not null default 5  check (mecanicos_goal between 2 and 20),
  gift_qty        integer not null default 5  check (gift_qty between 1 and 50),
  ticket_habituales text not null default 'optional' check (ticket_habituales in ('off', 'optional', 'required')),
  ticket_mecanicos  text not null default 'required' check (ticket_mecanicos in ('off', 'optional', 'required')),
  use_series      boolean not null default false,                          -- los comprobantes se distinguen por serie o caja
  updated_at      timestamptz not null default now(),
  updated_by      uuid
);
insert into club.config default values;

create table club.authorized_refs (
  pos   integer not null,
  ref   text not null check (char_length(btrim(ref)) between 1 and 30),
  label text not null default '' check (char_length(label) <= 60)
);
create unique index authorized_refs_ref on club.authorized_refs (lower(ref));

-- Un comprobante (ticket, factura o nota) pertenece a UNA sola tarjeta de cliente y, dentro de ella, suma como
-- máximo una vez por club (una en Habituales y una en Mecánicos, si la compra cumple las reglas de ambos).
-- Lo garantizan dos restricciones, aunque dos empleados lo registren a la vez con identificadores de acción distintos:
--   · la clave primaria: el mismo comprobante no se repite en el mismo club de la misma tarjeta;
--   · la restricción de exclusión: dos filas con la misma serie y el mismo número no pueden tener tarjetas distintas.
-- Al anular un movimiento, su comprobante se libera (se puede registrar bien). La otra fila de la misma tarjeta,
-- si existe, sigue reservando el comprobante frente a otras tarjetas.
create table club.tickets (
  code     text not null,
  program  text not null check (program in ('habituales', 'mecanicos')),
  series   text not null default '',
  ticket   text not null,
  event_id text not null,
  primary key (code, program, series, ticket),
  constraint tickets_one_card exclude using gist (
    series extensions.gist_text_ops with =,
    ticket extensions.gist_text_ops with =,
    code   extensions.gist_text_ops with <>
  ),
  foreign key (code, event_id) references club.events (code, id) on delete cascade
);

-- Código de recuperación de un solo uso, emitido por el personal y enviado al teléfono registrado.
create table club.recovery_codes (
  code          text primary key references club.customers (code) on delete cascade,
  token_hash    bytea not null,
  issued_by     uuid,
  revoke_others boolean not null default false,
  expires_at    timestamptz not null,
  attempts      integer not null default 0
);

create table club.audit (
  id     bigint generated always as identity primary key,
  ts     timestamptz not null default now(),
  uid    uuid,
  action text not null,
  code   text,
  detail jsonb
);

alter table club.staff          enable row level security;
alter table club.customers      enable row level security;
alter table club.devices        enable row level security;
alter table club.events         enable row level security;
alter table club.config         enable row level security;
alter table club.authorized_refs enable row level security;
alter table club.recovery_codes enable row level security;
alter table club.tickets        enable row level security;
alter table club.audit          enable row level security;
revoke all on all tables in schema club from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all tables in schema club from anon;
    revoke all on schema club from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema club from authenticated;
    revoke all on schema club from authenticated;
  end if;
end $$;

/* Los movimientos no se editan ni se borran (salvo al borrar a un cliente a petición suya). */
create function club.events_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('club.erasing', true) = 'on' then
    return old;
  end if;
  raise exception 'EVENTS_IMMUTABLE' using errcode = 'P0001',
    hint = 'Los movimientos no se editan ni se borran: se anulan con un movimiento nuevo.';
end $$;
create trigger events_no_update before update on club.events
  for each row execute function club.events_immutable();
create trigger events_no_delete before delete on club.events
  for each row execute function club.events_immutable();

/* --------------------------------------------------------------- utilidades */

create function club.fail(p_code text, p_hint text default null, p_detail text default null)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using errcode = case
    when p_code in ('NOT_STAFF', 'NOT_ADMIN') then 'PT403'
    when p_code = 'NO_SESSION' then 'PT401'
    else 'P0001' end, hint = coalesce(p_hint, ''), detail = coalesce(p_detail, '');
end $$;

create function club.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active);
$$;

create function club.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from club.staff s where s.uid = auth.uid() and s.active and s.role = 'admin');
$$;

create function club.require_session() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then perform club.fail('NO_SESSION', 'Abre la tarjeta desde el enlace del Club.'); end if;
  return auth.uid();
end $$;

create function club.require_staff() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not club.is_staff() then perform club.fail('NOT_STAFF', 'Solo el personal autorizado puede hacer esto.'); end if;
end $$;

create function club.require_admin() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not club.is_admin() then perform club.fail('NOT_ADMIN', 'Solo un administrador puede hacer esto.'); end if;
end $$;

/* Teléfono canónico: solo dígitos y con código de país (Venezuela, 58, si falta). Igual que canonPhone() en js/core.js. */
create function club.canon_phone(p_raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare s text := btrim(coalesce(p_raw, '')); d text;
begin
  d := regexp_replace(s, '\D', '', 'g');
  if left(s, 1) = '+' then return d; end if;
  if left(d, 2) = '00' then return substr(d, 3); end if;
  if char_length(d) = 11 and left(d, 1) = '0' then return '58' || substr(d, 2); end if;
  if char_length(d) = 10 and left(d, 1) in ('2', '4') then return '58' || d; end if;
  return d;
end $$;

create function club.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- sin I, L, O, 0, 1
  lim constant int := 248;                                      -- 256 - (256 % 31): descarta bytes que sesgarían
  out text := ''; bytes bytea; i int; b int;
begin
  while char_length(out) < 8 loop
    bytes := extensions.gen_random_bytes(16);
    for i in 0..15 loop
      b := get_byte(bytes, i);
      if b < lim and char_length(out) < 8 then out := out || substr(alphabet, (b % 31) + 1, 1); end if;
    end loop;
  end loop;
  return 'LUS-' || substr(out, 1, 4) || '-' || substr(out, 5, 4);
end $$;

/* Comprobante normalizado: sin espacios, en mayúsculas y sin ceros a la izquierda si es solo número
   («000123», «123» y « 123 » son el mismo). Igual que normalizeTicket() en js/core.js. */
create function club.norm_ticket(p text) returns text
language sql immutable set search_path = '' as $$
  select case when t ~ '^[0-9]+$' then coalesce(nullif(ltrim(t, '0'), ''), '0') else t end
  from (select upper(regexp_replace(btrim(coalesce(p, '')), '\s+', '', 'g')) as t) x;
$$;

/* Sellos vigentes de un club: los del último movimiento no anulado. */
create function club.stamps_of(p_code text, p_program text) returns integer
language sql stable set search_path = '' as $$
  select coalesce((
    select e.after_stamps from club.events e
    where e.code = p_code and e.program = p_program and e.type in ('purchase', 'redeem')
      and not exists (select 1 from club.events v where v.code = e.code and v.type = 'void' and v.voids = e.id)
    order by e.seq desc limit 1), 0);
$$;

create function club.config_json(p_with_refs boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'habituales', jsonb_build_object('goal', c.habituales_goal),
    'tickets', jsonb_build_object('habituales', c.ticket_habituales, 'mecanicos', c.ticket_mecanicos, 'series', c.use_series),
    'mecanicos', jsonb_build_object(
      'goal', c.mecanicos_goal,
      'giftQty', c.gift_qty,
      'refs', case when p_with_refs then coalesce((
          select jsonb_agg(jsonb_build_object('ref', r.ref, 'label', r.label) order by r.pos)
          from club.authorized_refs r), '[]'::jsonb) else '[]'::jsonb end))
  from club.config c;
$$;

/* La tarjeta tal como la espera la interfaz (mismo formato que el almacenamiento local). */
create function club.card(p_code text, p_for_staff boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', c.code, 'name', c.name, 'business', c.business, 'phone', c.phone,
    'createdAt', (extract(epoch from c.created_at) * 1000)::bigint,
    'mechanic', jsonb_strip_nulls(jsonb_build_object(
      'active', c.mechanic_active,
      'ts', case when c.mechanic_since is not null then (extract(epoch from c.mechanic_since) * 1000)::bigint end)),
    'events', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', e.id, 'program', e.program, 'type', e.type,
        'ts', (extract(epoch from e.ts) * 1000)::bigint,
        'note', e.note,
        'staff', case when p_for_staff then e.staff_name else '' end,
        'valid', e.valid,
        'after', case when e.after_stamps is not null then jsonb_build_object('stamps', e.after_stamps) end,
        'ref', e.voids, 'goal', e.goal,
        'ticket', case when p_for_staff then e.ticket end,
        'series', case when p_for_staff and e.ticket is not null then nullif(e.series, '') end,
        'consumedPurchase', case when e.consumed_purchase then true end,
        'giftQty', e.gift_qty, 'giftRef', e.gift_ref, 'giftLabel', e.gift_label,
        'active', e.active)) order by e.seq)
      from club.events e where e.code = c.code), '[]'::jsonb))
  from club.customers c where c.code = p_code;
$$;

create function club.audit(p_action text, p_code text, p_detail jsonb default null) returns void
language sql volatile set search_path = '' as $$
  insert into club.audit (uid, action, code, detail) values (auth.uid(), p_action, p_code, p_detail);
$$;

/* Añade a un usuario de Supabase Auth ya creado y con correo confirmado al personal.
   Se ejecuta a mano desde el editor SQL (no está expuesta por la API). */
create function club.add_staff(p_email text, p_name text, p_role text default 'staff') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid;
begin
  select u.id into v_uid from auth.users u
   where lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null;
  if v_uid is null then
    raise exception 'No hay un usuario con ese correo confirmado en Authentication > Users.';
  end if;
  insert into club.staff (uid, name, role) values (v_uid, p_name, p_role)
  on conflict (uid) do update set name = excluded.name, role = excluded.role, active = true;
  insert into club.audit (uid, action, detail) values (v_uid, 'staff_added', jsonb_build_object('role', p_role));
  return v_uid;
end $$;

create function club.deactivate_staff(p_email text) returns void
language sql security definer set search_path = '' as $$
  update club.staff set active = false
   where uid in (select id from auth.users where lower(email) = lower(btrim(p_email)));
$$;
revoke all on function club.add_staff(text, text, text) from public;
revoke all on function club.deactivate_staff(text) from public;

/* Reserva el comprobante. Si otro movimiento lo tomó entre tanto, la clave primaria lo impide y todo se deshace. */
create function club.claim_ticket(p_code text, p_program text, p_series text, p_ticket text, p_event text) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if p_ticket is null then return; end if;
  insert into club.tickets (code, program, series, ticket, event_id) values (p_code, p_program, p_series, p_ticket, p_event);
exception
  when unique_violation then
    perform club.fail('DUPLICATE_TICKET', 'Este comprobante ya se registró en esta tarjeta.');
  when exclusion_violation then
    perform club.fail('TICKET_OTHER_CARD', 'Este comprobante ya se registró en otra tarjeta.');
end $$;

/* ------------------------------------------------- API pública (public.club_*) */

create function public.club_get_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select club.config_json(club.is_staff());
$$;

create function public.club_whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('staff', true, 'admin', s.role = 'admin', 'name', s.name)
    from club.staff s where s.uid = auth.uid() and s.active),
    jsonb_build_object('staff', false, 'admin', false));
$$;

create function public.club_save_config(p_config jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  errs jsonb := '{}'::jsonb;
  hg text := p_config #>> '{habituales,goal}';
  mg text := p_config #>> '{mecanicos,goal}';
  gq text := p_config #>> '{mecanicos,giftQty}';
  refs jsonb := coalesce(p_config #> '{mecanicos,refs}', '[]'::jsonb);
  th text := coalesce(p_config #>> '{tickets,habituales}', (select ticket_habituales from club.config));
  tm text := coalesce(p_config #>> '{tickets,mecanicos}', (select ticket_mecanicos from club.config));
  ts_raw text := p_config #>> '{tickets,series}';
  ts boolean;
  r jsonb; seen text[] := '{}'; n int := 0; rf text; lb text;
begin
  perform club.require_admin();
  if not coalesce(case when hg ~ '^\d{1,3}$' then hg::int between 2 and 20 end, false) then
    errs := errs || jsonb_build_object('habituales.goal', 'La meta debe ser un número entero entre 2 y 20.'); end if;
  if not coalesce(case when mg ~ '^\d{1,3}$' then mg::int between 2 and 20 end, false) then
    errs := errs || jsonb_build_object('mecanicos.goal', 'La meta debe ser un número entero entre 2 y 20.'); end if;
  if not coalesce(case when gq ~ '^\d{1,3}$' then gq::int between 1 and 50 end, false) then
    errs := errs || jsonb_build_object('mecanicos.giftQty', 'La cantidad debe ser un entero entre 1 y 50.'); end if;
  if th not in ('off', 'optional', 'required') then errs := errs || jsonb_build_object('tickets.habituales', 'Elige si se pide el comprobante.'); end if;
  if tm not in ('off', 'optional', 'required') then errs := errs || jsonb_build_object('tickets.mecanicos', 'Elige si se pide el comprobante.'); end if;
  if ts_raw is not null and ts_raw not in ('true', 'false') then errs := errs || jsonb_build_object('tickets.series', 'Indica si los comprobantes tienen serie o caja.'); end if;
  ts := coalesce(case when ts_raw in ('true', 'false') then ts_raw::boolean end, (select use_series from club.config));
  if jsonb_typeof(refs) <> 'array' then refs := '[]'::jsonb; end if;
  if jsonb_array_length(refs) > 20 then errs := errs || jsonb_build_object('mecanicos.refs', 'Máximo 20 referencias.'); end if;
  for r in select * from jsonb_array_elements(refs) loop
    rf := btrim(coalesce(r ->> 'ref', '')); lb := btrim(coalesce(r ->> 'label', ''));
    if rf = '' or char_length(rf) > 30 or char_length(lb) > 60 then
      errs := errs || jsonb_build_object('mecanicos.refs', 'Cada referencia necesita un código de hasta 30 caracteres y una descripción de hasta 60.'); exit;
    end if;
    if lower(rf) = any (seen) then
      errs := errs || jsonb_build_object('mecanicos.refs', 'La referencia ' || rf || ' está repetida.'); exit;
    end if;
    seen := seen || lower(rf);
  end loop;
  if errs <> '{}'::jsonb then perform club.fail('INVALID', 'Ajustes no válidos', errs::text); end if;

  update club.config set habituales_goal = hg::int, mecanicos_goal = mg::int, gift_qty = gq::int,
    ticket_habituales = th, ticket_mecanicos = tm, use_series = ts,
    updated_at = now(), updated_by = auth.uid();
  delete from club.authorized_refs;
  for r in select * from jsonb_array_elements(refs) loop
    n := n + 1;
    insert into club.authorized_refs (pos, ref, label) values (n, btrim(r ->> 'ref'), btrim(coalesce(r ->> 'label', '')));
  end loop;
  perform club.audit('config_saved', null, club.config_json(true));
  return club.config_json(true);
end $$;

create function public.club_signup(p_name text, p_business text, p_phone text, p_consent boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := club.require_session();
  errs jsonb := '{}'::jsonb;
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_business text := regexp_replace(btrim(coalesce(p_business, '')), '\s+', ' ', 'g');
  v_phone text := btrim(coalesce(p_phone, ''));
  v_shown text; v_key text; v_digits int; v_code text; tries int := 0;
begin
  v_key := club.canon_phone(v_phone);
  v_shown := case when left(v_phone, 1) = '+' then '+' else '' end || regexp_replace(v_phone, '\D', '', 'g');
  v_digits := char_length(regexp_replace(v_phone, '\D', '', 'g'));
  if char_length(v_name) < 2 or char_length(v_name) > 80 then errs := errs || jsonb_build_object('name', 'Escribe tu nombre.'); end if;
  if char_length(v_business) < 2 or char_length(v_business) > 80 then errs := errs || jsonb_build_object('business', 'Escribe el nombre de tu taller o negocio.'); end if;
  if v_digits < 7 or v_digits > 15 then errs := errs || jsonb_build_object('phone', 'Escribe un teléfono válido, con código de área.'); end if;
  if p_consent is not true then errs := errs || jsonb_build_object('consent', 'Necesitamos tu permiso para guardar estos datos.'); end if;
  if errs <> '{}'::jsonb then perform club.fail('INVALID', 'Datos no válidos', errs::text); end if;

  -- Cada sesión puede crear pocas tarjetas: evita altas en masa con una sola sesión anónima.
  if (select count(*) from club.devices d where d.uid = v_uid and d.via = 'signup') >= 3 then
    perform club.fail('TOO_MANY', 'Esta sesión ya creó varias tarjetas. Escríbenos por WhatsApp.');
  end if;

  loop
    tries := tries + 1;
    v_code := club.new_code();
    begin
      insert into club.customers (code, name, business, phone, phone_key, consent_at)
      values (v_code, v_name, v_business, v_shown, v_key, now());
      exit;
    exception when unique_violation then
      if exists (select 1 from club.customers c where c.phone_key = v_key) then
        perform club.fail('PHONE_EXISTS', 'Ya hay una tarjeta con este teléfono.');
      end if;
      if tries >= 5 then raise; end if;   -- choque de código (casi imposible): se reintenta
    end;
  end loop;
  insert into club.devices (uid, code, via) values (v_uid, v_code, 'signup');
  return club.card(v_code, false);
end $$;

create function public.club_my_cards() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(club.card(d.code, false) order by d.linked_at), '[]'::jsonb)
  from club.devices d where d.uid = auth.uid();
$$;

/* Una tarjeta: el personal ve cualquiera; un cliente solo las suyas. Si no hay permiso, igual que si no existiera. */
create function public.club_get_card(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when club.is_staff() then club.card(p_code, true)
    when exists (select 1 from club.devices d where d.uid = auth.uid() and d.code = p_code) then club.card(p_code, false)
  end;
$$;

create function public.club_unlink_device(p_code text) returns void
language sql volatile security definer set search_path = '' as $$
  delete from club.devices where uid = auth.uid() and code = p_code;
$$;

create function public.club_find_customers(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(p_query, '')));
  digits text := regexp_replace(q, '\D', '', 'g');
  m text[] := regexp_match(upper(coalesce(p_query, '')), 'LUS[\s_-]*([A-Z0-9]{4})[\s_-]*([A-Z0-9]{4})');
  qcode text := case when m is not null then 'LUS-' || m[1] || '-' || m[2] end;
begin
  perform club.require_staff();
  return coalesce((
    select jsonb_agg(club.card(x.code, true) order by x.name)
    from (
      select c.code, c.name from club.customers c
      where q = ''
         or c.code = qcode
         or strpos(lower(c.name), q) > 0 or strpos(lower(c.business), q) > 0 or strpos(lower(c.code), q) > 0
         or (char_length(digits) >= 4 and (strpos(regexp_replace(c.phone, '\D', '', 'g'), digits) > 0 or strpos(c.phone_key, digits) > 0))
      order by c.name limit 30) x), '[]'::jsonb);
end $$;

create function public.club_recent_events(p_limit integer default 8) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform club.require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'customer', club.card(x.code, true),
      'event', (select ev from jsonb_array_elements(club.card(x.code, true) -> 'events') ev where ev ->> 'id' = x.id)) order by x.seq desc)
    from (select e.code, e.id, e.seq from club.events e order by e.seq desc limit least(greatest(coalesce(p_limit, 8), 1), 30)) x), '[]'::jsonb);
end $$;

/* Sumar sello, canjear, anular, activar o desactivar al mecánico. Solo personal con sesión. */
create function public.club_add_event(
  p_code text, p_op text, p_program text, p_type text,
  p_note text default '', p_valid boolean default false, p_gift_ref text default '', p_active boolean default null,
  p_ticket text default '', p_series text default ''
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c club.customers%rowtype;
  cfg club.config%rowtype;
  v_staff club.staff%rowtype;
  v_goal int; v_stamps int; v_note text; v_last text; v_ref club.authorized_refs%rowtype;
  v_needs_access boolean; v_valid_required boolean; v_redeem_uses_purchase boolean;
  v_tmode text; v_ticket text; v_series text := ''; v_uses_purchase boolean;
  v_prev record;
begin
  perform club.require_staff();
  select * into v_staff from club.staff s where s.uid = auth.uid();

  if p_op is null or p_op !~ '^[A-Za-z0-9_-]{8,64}$' then perform club.fail('BAD_OP', 'Falta el identificador de la acción.'); end if;
  if p_program not in ('habituales', 'mecanicos') then perform club.fail('BAD_PROGRAM', 'Club desconocido: ' || coalesce(p_program, '')); end if;
  if p_type not in ('purchase', 'redeem', 'void', 'access') then perform club.fail('BAD_TYPE', 'Movimiento desconocido: ' || coalesce(p_type, '')); end if;

  -- Una sola acción a la vez por tarjeta: dos pulsaciones simultáneas se atienden una detrás de otra.
  select * into c from club.customers x where x.code = p_code for update;
  if not found then perform club.fail('NOT_FOUND', 'No existe esa tarjeta.'); end if;

  if exists (select 1 from club.events e where e.code = p_code and e.id = p_op) then
    return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', true);
  end if;

  select * into cfg from club.config;
  v_needs_access := p_program = 'mecanicos';
  v_valid_required := p_program = 'mecanicos';
  v_redeem_uses_purchase := p_program = 'mecanicos';
  v_goal := case p_program when 'habituales' then cfg.habituales_goal else cfg.mecanicos_goal end;
  v_note := left(btrim(coalesce(p_note, '')), 80);

  if p_type = 'access' then
    if not v_needs_access then perform club.fail('BAD_TYPE', 'Este club no necesita activación.'); end if;
    if c.mechanic_active = (p_active is true) then
      return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', true);
    end if;
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, active)
    values (p_code, p_op, p_program, 'access', v_note, auth.uid(), v_staff.name, p_active is true);
    update club.customers set mechanic_active = (p_active is true), mechanic_since = now() where code = p_code;
    perform club.audit('access', p_code, jsonb_build_object('active', p_active is true));
    return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', false);
  end if;

  if p_type = 'void' then
    select e.id into v_last from club.events e
     where e.code = p_code and e.program = p_program and e.type in ('purchase', 'redeem')
       and not exists (select 1 from club.events v where v.code = e.code and v.type = 'void' and v.voids = e.id)
     order by e.seq desc limit 1;
    if v_last is null then perform club.fail('NOTHING_TO_VOID', 'No hay movimientos que anular.'); end if;
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, voids)
    values (p_code, p_op, p_program, 'void', v_note, auth.uid(), v_staff.name, v_last);
    delete from club.tickets t where t.code = p_code and t.event_id = v_last;   -- el comprobante anulado se libera
    return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', false);
  end if;

  -- purchase / redeem
  if v_needs_access and not c.mechanic_active then perform club.fail('NO_ACCESS', 'Este cliente no tiene activada la tarjeta.'); end if;
  v_stamps := club.stamps_of(p_code, p_program);

  -- Comprobante: lo llevan las compras y el canje que se hace en una compra (Mecánicos).
  -- Se valida ANTES de mirar sellos, para que repetir el comprobante de un canje no pueda ni entregar otro premio
  -- ni sumar un sello al ciclo siguiente.
  v_uses_purchase := p_type = 'purchase' or (p_type = 'redeem' and v_redeem_uses_purchase);
  v_tmode := case p_program when 'habituales' then cfg.ticket_habituales else cfg.ticket_mecanicos end;
  if v_uses_purchase and v_tmode <> 'off' then
    v_ticket := club.norm_ticket(p_ticket);
    if v_ticket = '' then
      if v_tmode = 'required' then perform club.fail('TICKET_REQUIRED', 'Escribe el número del comprobante de esta compra.'); end if;
      v_ticket := null;
    else
      if v_ticket !~ '^[A-Z0-9][A-Z0-9./-]{0,29}$' then
        perform club.fail('BAD_TICKET', 'El comprobante solo puede llevar letras, números, punto, guion y barra (máx. 30).'); end if;
      if cfg.use_series then
        v_series := upper(regexp_replace(btrim(coalesce(p_series, '')), '\s+', '', 'g'));
        if v_series = '' then perform club.fail('SERIES_REQUIRED', 'Indica la serie o caja del comprobante.'); end if;
        if v_series !~ '^[A-Z0-9][A-Z0-9./-]{0,11}$' then perform club.fail('BAD_SERIES', 'La serie o caja solo puede llevar letras, números, punto, guion y barra (máx. 12).'); end if;
      end if;
      -- Las reservas del mismo comprobante se hacen de una en una (aunque sean de tarjetas distintas): así la segunda
      -- ve la primera ya guardada y recibe un aviso claro, en vez de un bloqueo mutuo entre las dos inserciones.
      -- (La tarjeta ya está bloqueada arriba; este es el único otro bloqueo que se toma, así que no hay ciclos.)
      perform pg_advisory_xact_lock(hashtextextended('club.ticket|' || v_series || '|' || v_ticket, 0));
      -- ¿Lo tiene ya OTRA tarjeta (en cualquier club)? Gana el primer registro.
      select e.ts, e.staff_name, e.type, c2.name into v_prev
        from club.tickets t
        join club.events e on e.code = t.code and e.id = t.event_id
        join club.customers c2 on c2.code = t.code
       where t.code <> p_code and t.series = v_series and t.ticket = v_ticket
       limit 1;
      if found then
        perform club.fail('TICKET_OTHER_CARD', 'Este comprobante ya se registró en otra tarjeta.',
          jsonb_build_object('ts', (extract(epoch from v_prev.ts) * 1000)::bigint, 'by', v_prev.staff_name,
                             'type', v_prev.type, 'name', v_prev.name)::text);
      end if;
      select e.ts, e.staff_name, e.type into v_prev
        from club.tickets t join club.events e on e.code = t.code and e.id = t.event_id
       where t.code = p_code and t.program = p_program and t.series = v_series and t.ticket = v_ticket;
      if found then
        perform club.fail('DUPLICATE_TICKET', 'Este comprobante ya se registró en esta tarjeta.',
          jsonb_build_object('ts', (extract(epoch from v_prev.ts) * 1000)::bigint, 'by', v_prev.staff_name, 'type', v_prev.type)::text);
      end if;
    end if;
  end if;

  if p_type = 'purchase' then
    if v_valid_required and p_valid is not true then
      perform club.fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.'); end if;
    if v_stamps >= v_goal then perform club.fail('REWARD_READY', 'La tarjeta está completa: primero se entrega el premio.'); end if;
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, valid, after_stamps, ticket, series)
    values (p_code, p_op, p_program, 'purchase', v_note, auth.uid(), v_staff.name, p_valid is true, v_stamps + 1, v_ticket, v_series);
    perform club.claim_ticket(p_code, p_program, v_series, v_ticket, p_op);
    return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', false);
  end if;

  -- redeem
  if v_stamps < v_goal then perform club.fail('NOT_READY', 'Todavía no alcanza la meta.'); end if;
  if v_redeem_uses_purchase then
    if p_valid is not true then perform club.fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.'); end if;
    select * into v_ref from club.authorized_refs r where lower(r.ref) = lower(btrim(coalesce(p_gift_ref, '')));
    if not found then perform club.fail('BAD_REF', 'Elige una referencia de empacadura autorizada.'); end if;
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, valid, after_stamps, goal,
                             consumed_purchase, gift_qty, gift_ref, gift_label, ticket, series)
    values (p_code, p_op, p_program, 'redeem', v_note, auth.uid(), v_staff.name, true, 0, v_goal,
            true, cfg.gift_qty, v_ref.ref, v_ref.label, v_ticket, v_series);
    perform club.claim_ticket(p_code, p_program, v_series, v_ticket, p_op);
  else
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, after_stamps, goal)
    values (p_code, p_op, p_program, 'redeem', v_note, auth.uid(), v_staff.name, 0, v_goal);
  end if;
  return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', false);
end $$;

/* ---------------------------------------------------- recuperar la tarjeta */

/* El personal emite un código de 8 dígitos y se lo envía por WhatsApp al teléfono registrado.
   Quien lo recibe demuestra que controla ese teléfono. */
create function public.club_issue_recovery(p_code text, p_revoke_others boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c club.customers%rowtype; token text; v_exp timestamptz := now() + interval '15 minutes';
begin
  perform club.require_staff();
  select * into c from club.customers x where x.code = p_code;
  if not found then perform club.fail('NOT_FOUND', 'No existe esa tarjeta.'); end if;
  token := lpad((('x' || encode(extensions.gen_random_bytes(6), 'hex'))::bit(48)::bigint % 100000000)::text, 8, '0');
  insert into club.recovery_codes (code, token_hash, issued_by, revoke_others, expires_at, attempts)
  values (p_code, sha256(convert_to(p_code || ':' || token, 'UTF8')), auth.uid(), p_revoke_others is true, v_exp, 0)
  on conflict (code) do update set token_hash = excluded.token_hash, issued_by = excluded.issued_by,
    revoke_others = excluded.revoke_others, expires_at = excluded.expires_at, attempts = 0;
  perform club.audit('recovery_issued', p_code, jsonb_build_object('revoke_others', p_revoke_others is true));
  return jsonb_build_object('token', token, 'phone', c.phone, 'expiresAt', (extract(epoch from v_exp) * 1000)::bigint);
end $$;

/* El cliente, en su teléfono nuevo, escribe su teléfono y el código recibido. Los fallos se devuelven
   (no se lanzan) para que el contador de intentos se guarde. */
create function public.club_recover(p_phone text, p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := club.require_session();
  c club.customers%rowtype; r club.recovery_codes%rowtype;
  bad constant jsonb := jsonb_build_object('ok', false, 'error', 'BAD_CODE');
begin
  select * into c from club.customers x where x.phone_key = club.canon_phone(p_phone);
  if not found then return bad; end if;
  select * into r from club.recovery_codes x where x.code = c.code for update;
  if not found or r.expires_at < now() or r.attempts >= 5 then return bad; end if;
  if r.token_hash is distinct from sha256(convert_to(c.code || ':' || regexp_replace(coalesce(p_token, ''), '\D', '', 'g'), 'UTF8')) then
    update club.recovery_codes set attempts = attempts + 1 where code = c.code;
    return bad;
  end if;
  delete from club.recovery_codes where code = c.code;
  if r.revoke_others then delete from club.devices d where d.code = c.code and d.uid <> v_uid; end if;
  insert into club.devices (uid, code, via) values (v_uid, c.code, 'recovery') on conflict do nothing;
  perform club.audit('recovered', c.code, jsonb_build_object('revoke_others', r.revoke_others));
  return jsonb_build_object('ok', true, 'customer', club.card(c.code, false));
end $$;

/* A petición del cliente (privacidad): borra su ficha y todos sus movimientos. */
create function public.club_admin_delete_customer(p_code text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform club.require_admin();
  perform set_config('club.erasing', 'on', true);
  delete from club.customers where code = p_code;
  if not found then perform club.fail('NOT_FOUND', 'No existe esa tarjeta.'); end if;
  perform club.audit('customer_deleted', p_code, null);
end $$;

/* ------------------------------------------------------------------ permisos */

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'club\_%'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f.sig);
    end if;
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function public.club_get_config() to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function
      public.club_get_config(), public.club_whoami(),
      public.club_signup(text, text, text, boolean), public.club_my_cards(),
      public.club_get_card(text), public.club_unlink_device(text), public.club_recover(text, text),
      public.club_find_customers(text), public.club_recent_events(integer),
      public.club_add_event(text, text, text, text, text, boolean, text, boolean, text, text),
      public.club_issue_recovery(text, boolean), public.club_save_config(jsonb),
      public.club_admin_delete_customer(text)
    to authenticated;
  end if;
end $$;
