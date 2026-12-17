-- Recibo imprimible: get_payment suma los datos del cliente y el saldo luego del pago.
create or replace function get_payment(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id, 'number', doc_label(p.number), 'at', p.created_at, 'amount', p.amount, 'method', p.method, 'note', p.note,
    'balance_after', p.balance_after,
    'client', jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'phone', c.phone, 'cuit', c.cuit),
    'voided', case when v.payment_id is null then null else jsonb_build_object('at', v.voided_at, 'reason', v.reason) end)
    from payments p join clients c on c.id = p.client_id left join payment_voids v on v.payment_id = p.id
   where p.id = p_id
$$;

revoke execute on function get_payment(uuid) from public, anon;
grant execute on function get_payment(uuid) to authenticated;
