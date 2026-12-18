-- Club Lusitana · tercera migración: el café de Habituales se entrega en la visita siguiente a la meta,
-- y las referencias internas de empacaduras dejan de viajar al cliente.
--
-- Qué hace
--   1. Habituales: el último sello DESBLOQUEA el premio y el canje es una operación aparte que se hace en una
--      visita posterior con compra (otro día natural en Caracas). Esa compra se gasta en el canje: deja la
--      tarjeta en 0 y NO suma sello al ciclo siguiente. Si hay comprobante (según los Ajustes), se registra y
--      no se puede repetir. Interruptor en Ajustes (apagado por defecto): club.config.habituales_same_day_redeem
--      permite entregarlo el mismo día (para pruebas o si Lusitana lo decide).
--      Error nuevo: SAME_VISIT.
--   2. Mecánicos: igual que antes (canje en la sexta compra válida, con referencia autorizada).
--   3. La tarjeta que recibe el cliente (club.card con p_for_staff = false) ya no incluye giftRef ni giftLabel
--      (la referencia interna de la empacadura). El personal las sigue viendo. Se conservan giftQty y las fechas.
--
-- Qué NO cambia: tablas, restricciones, comprobantes duplicados entre tarjetas, metas, premios ni el catálogo.
-- Solo añade una columna con valor por defecto. Reversión: supabase/rollback/20261219000000_club_next_visit.rollback.sql

alter table club.config add column if not exists habituales_same_day_redeem boolean not null default false;

create or replace function club.config_json(p_with_refs boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'habituales', jsonb_build_object('goal', c.habituales_goal, 'sameDayRedeem', c.habituales_same_day_redeem),
    'tickets', jsonb_build_object('habituales', c.ticket_habituales, 'mecanicos', c.ticket_mecanicos, 'series', c.use_series),
    'mecanicos', jsonb_build_object(
      'goal', c.mecanicos_goal,
      'giftQty', c.gift_qty,
      'refs', case when p_with_refs then coalesce((
          select jsonb_agg(jsonb_build_object('ref', r.ref, 'label', r.label) order by r.pos)
          from club.authorized_refs r), '[]'::jsonb) else '[]'::jsonb end))
  from club.config c;
$$;

create or replace function club.card(p_code text, p_for_staff boolean) returns jsonb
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
        'giftQty', e.gift_qty,
        'giftRef', case when p_for_staff then e.gift_ref end, 'giftLabel', case when p_for_staff then e.gift_label end,
        'active', e.active)) order by e.seq)
      from club.events e where e.code = c.code), '[]'::jsonb))
  from club.customers c where c.code = p_code;
$$;

create or replace function public.club_save_config(p_config jsonb) returns jsonb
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
  sd_raw text := p_config #>> '{habituales,sameDayRedeem}';
  sd boolean;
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
  if sd_raw is not null and sd_raw not in ('true', 'false') then errs := errs || jsonb_build_object('habituales.sameDayRedeem', 'Indica si el café puede entregarse el mismo día del último sello.'); end if;
  sd := coalesce(case when sd_raw in ('true', 'false') then sd_raw::boolean end, (select habituales_same_day_redeem from club.config));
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
    ticket_habituales = th, ticket_mecanicos = tm, use_series = ts, habituales_same_day_redeem = sd,
    updated_at = now(), updated_by = auth.uid();
  delete from club.authorized_refs;
  for r in select * from jsonb_array_elements(refs) loop
    n := n + 1;
    insert into club.authorized_refs (pos, ref, label) values (n, btrim(r ->> 'ref'), btrim(coalesce(r ->> 'label', '')));
  end loop;
  perform club.audit('config_saved', null, club.config_json(true));
  return club.config_json(true);
end $$;

create or replace function public.club_add_event(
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
  v_prev record; v_reached timestamptz;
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
  v_redeem_uses_purchase := true;   -- el canje se hace en una compra, en los dos clubes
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

  -- redeem: se hace en una compra y esa compra se gasta en el canje (no suma sello al ciclo siguiente).
  if v_stamps < v_goal then perform club.fail('NOT_READY', 'Todavía no alcanza la meta.'); end if;
  if p_program = 'habituales' and not cfg.habituales_same_day_redeem then
    -- El premio se desbloquea con el último sello y se entrega en una visita posterior (otro día natural en Caracas).
    select e.ts into v_reached from club.events e
     where e.code = p_code and e.program = 'habituales' and e.type in ('purchase', 'redeem')
       and not exists (select 1 from club.events v where v.code = e.code and v.type = 'void' and v.voids = e.id)
     order by e.seq desc limit 1;
    if (v_reached at time zone 'America/Caracas')::date >= (now() at time zone 'America/Caracas')::date then
      perform club.fail('SAME_VISIT', 'El premio se entrega en la próxima visita con compra, no el mismo día del último sello.');
    end if;
  end if;
  if p_program = 'mecanicos' then
    if p_valid is not true then perform club.fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.'); end if;
    select * into v_ref from club.authorized_refs r where lower(r.ref) = lower(btrim(coalesce(p_gift_ref, '')));
    if not found then perform club.fail('BAD_REF', 'Elige una referencia de empacadura autorizada.'); end if;
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, valid, after_stamps, goal,
                             consumed_purchase, gift_qty, gift_ref, gift_label, ticket, series)
    values (p_code, p_op, p_program, 'redeem', v_note, auth.uid(), v_staff.name, true, 0, v_goal,
            true, cfg.gift_qty, v_ref.ref, v_ref.label, v_ticket, v_series);
  else
    insert into club.events (code, id, program, type, note, staff_uid, staff_name, valid, after_stamps, goal,
                             consumed_purchase, ticket, series)
    values (p_code, p_op, p_program, 'redeem', v_note, auth.uid(), v_staff.name, false, 0, v_goal,
            true, v_ticket, v_series);
  end if;
  perform club.claim_ticket(p_code, p_program, v_series, v_ticket, p_op);
  return jsonb_build_object('customer', club.card(p_code, true), 'duplicate', false);
end $$;

/* Igual que siempre: las funciones internas no se conceden a nadie (create or replace conserva los permisos de las públicas). */
revoke all on all functions in schema club from public, anon, authenticated;
