-- Reversión de 20261220000000_club_hide_mechanic.sql: devuelve club.card a su definición anterior
-- (la de 20261219000000_club_next_visit.sql). No toca datos ni permisos.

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

revoke all on all functions in schema club from public, anon, authenticated;
