-- Inicio personalizable: el acomodo de módulos se guarda por usuario, y dos lecturas para los módulos de plata.

-- ---------------------------------------------------------------- diseño guardado
create table dashboard_layouts (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  layout jsonb not null check (jsonb_typeof(layout) = 'object' and pg_column_size(layout) < 20000),
  updated_at timestamptz not null default now()
);
alter table dashboard_layouts enable row level security;
create policy own_select on dashboard_layouts for select to authenticated using (user_id = auth.uid());
create policy own_insert on dashboard_layouts for insert to authenticated with check (user_id = auth.uid());
create policy own_update on dashboard_layouts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_delete on dashboard_layouts for delete to authenticated using (user_id = auth.uid());
revoke all on dashboard_layouts from anon, authenticated;
grant select, insert, update, delete on dashboard_layouts to authenticated;

-- ---------------------------------------------------------------- ventas por día
-- Una fila por día (con ceros), del más viejo al de hoy, en hora de Buenos Aires. Vendido = total de remitos (contado y a cuenta).
create function dashboard_sales_series(p_days integer default 7)
returns table (day date, ventas numeric, costo numeric, n integer)
language sql stable security invoker set search_path = public, pg_temp
as $$
  with d as (
    select generate_series(ar_date(now()) - (greatest(least(coalesce(p_days, 7), 90), 1) - 1), ar_date(now()), interval '1 day')::date as day
  )
  select d.day,
         coalesce(sum(s.total), 0)::numeric,
         coalesce(sum(s.cost_total), 0)::numeric,
         count(s.id)::integer
    from d left join sales s on ar_date(s.created_at) = d.day
   group by d.day
   order by d.day
$$;

-- ---------------------------------------------------------------- plata y movimiento
-- Un solo viaje para los módulos de hoy, por cobrar, quién te debe, lo más pedido y actividad reciente.
create function dashboard_money()
returns jsonb
language sql stable security invoker set search_path = public, extensions, pg_temp
as $$
  with debt_days as (
    select coalesce(nullif((select settings->>'debt_days' from business limit 1), '')::int, 30) as n
  ), bal as (
    select c.id, c.name, b.balance,
           (select max(o.age_days) from client_open_debits o where o.client_id = c.id and o.unpaid > 0) as oldest_days
      from clients c join client_balance b on b.client_id = c.id
     where c.active and b.balance > 0
  ), today as (
    select coalesce(sum(total), 0) as ventas, coalesce(sum(cost_total), 0) as costo, count(*) as n
      from sales where ar_date(created_at) = ar_date(now())
  ), ev as (
    select s.created_at as at, 'sale'::text as kind, s.id,
           ('Remito ' || doc_label(s.number)) as title,
           coalesce(c.name, 'Mostrador') || ' · ' || case s.payment_type when 'cuenta' then 'cuenta corriente' else coalesce(s.payment_method::text, 'contado') end as sub,
           s.total as amount
      from sales s left join clients c on c.id = s.client_id
    union all
    select p.created_at, 'payment', p.id,
           ('Pago · recibo ' || doc_label(p.number)),
           c.name || ' · ' || p.method::text,
           p.amount
      from payments p join clients c on c.id = p.client_id
  )
  select jsonb_build_object(
    'today', (select to_jsonb(t) from today t),
    'receivable', jsonb_build_object(
      'total', coalesce((select sum(balance) from bal), 0),
      'accounts', (select count(*) from bal),
      'overdue_accounts', (select count(*) from bal where oldest_days > (select n from debt_days))
    ),
    'debtors', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select id, name, balance, oldest_days from bal order by balance desc, name limit 6) x), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select i.product_id as id, max(i.product_name) as name, sum(i.qty)::int as units
          from sale_items i join sales s on s.id = i.sale_id
         where ar_date(s.created_at) > ar_date(now()) - 7
         group by i.product_id order by sum(i.qty) desc, max(i.product_name) limit 6) x), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select at, kind, id, title, sub, amount from ev order by at desc limit 8) x), '[]'::jsonb)
  )
$$;

revoke execute on function dashboard_sales_series(integer), dashboard_money() from public, anon;
grant execute on function dashboard_sales_series(integer), dashboard_money() to authenticated;
