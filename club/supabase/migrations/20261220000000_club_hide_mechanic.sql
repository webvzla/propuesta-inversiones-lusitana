-- Club Lusitana · cuarta migración: un cliente sin acceso de Mecánicos no recibe nada de ese club.
--
-- Qué hace
--   La tarjeta que el servidor devuelve al TELÉFONO DEL CLIENTE (club.card con p_for_staff = false) omite
--   los movimientos de Mecánicos y la fecha de activación mientras mechanic_active sea false. Se queda solo
--   {"active": false}. Antes, la pestaña se ocultaba en la pantalla pero el historial viajaba igual en la respuesta.
--   Nada se borra: los movimientos, los sellos y los comprobantes siguen en la base. Si el personal vuelve a
--   activar al mecánico, la tarjeta vuelve a incluirlos y el progreso reaparece idéntico.
--   El personal (p_for_staff = true) recibe siempre el historial completo.
--
-- Qué NO toca: reglas de sellos, canjes, comprobantes, permisos, tablas, datos, metas, premios ni el catálogo.
-- Una sola función reemplazada: club.card(text, boolean). Reversión: supabase/rollback/20261220000000_club_hide_mechanic.rollback.sql

create or replace function club.card(p_code text, p_for_staff boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', c.code, 'name', c.name, 'business', c.business, 'phone', c.phone,
    'createdAt', (extract(epoch from c.created_at) * 1000)::bigint,
    'mechanic', case
      when p_for_staff or c.mechanic_active then jsonb_strip_nulls(jsonb_build_object(
        'active', c.mechanic_active,
        'ts', case when c.mechanic_since is not null then (extract(epoch from c.mechanic_since) * 1000)::bigint end))
      else jsonb_build_object('active', false) end,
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
      from club.events e
      where e.code = c.code
        and (p_for_staff or c.mechanic_active or e.program <> 'mecanicos')), '[]'::jsonb))
  from club.customers c where c.code = p_code;
$$;

/* Igual que siempre: las funciones internas no se conceden a nadie (create or replace conserva los permisos). */
revoke all on all functions in schema club from public, anon, authenticated;
