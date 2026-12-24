-- Cierre de caja: reporte de un día (hora de Buenos Aires), sin arqueo guardado.
-- Efectivo / transferencia = ventas de contado + cobros de cuenta corriente − reintegros de devoluciones de contado.
-- Los pagos anulados no cuentan (la plata no entró). Las ventas a cuenta se informan aparte: no entran a la caja.

create function cash_day(p_date date default null) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  with d as (select coalesce(p_date, ar_date(now())) as day),
  s as (select * from sales where ar_date(created_at) = (select day from d)),
  p as (select * from payments pa where ar_date(pa.created_at) = (select day from d)
          and not exists (select 1 from payment_voids v where v.payment_id = pa.id)),
  r as (select * from returns where ar_date(created_at) = (select day from d))
  select jsonb_build_object(
    'date', (select day from d),
    'sales_cash', coalesce((select sum(total) from s where payment_type = 'contado' and payment_method = 'efectivo'), 0),
    'sales_transfer', coalesce((select sum(total) from s where payment_type = 'contado' and payment_method = 'transferencia'), 0),
    'sales_account', coalesce((select sum(total) from s where payment_type = 'cuenta'), 0),
    'sales_total', coalesce((select sum(total) from s), 0),
    'sales_count', (select count(*) from s),
    'payments_cash', coalesce((select sum(amount) from p where method = 'efectivo'), 0),
    'payments_transfer', coalesce((select sum(amount) from p where method = 'transferencia'), 0),
    'payments_count', (select count(*) from p),
    'refunds_cash', coalesce((select sum(total) from r where refund_type = 'contado' and refund_method = 'efectivo'), 0),
    'refunds_transfer', coalesce((select sum(total) from r where refund_type = 'contado' and refund_method = 'transferencia'), 0),
    'returns_account', coalesce((select sum(total) from r where refund_type = 'cuenta'), 0),
    'returns_count', (select count(*) from r))
$$;

revoke execute on function cash_day(date) from public, anon;
grant execute on function cash_day(date) to authenticated;
