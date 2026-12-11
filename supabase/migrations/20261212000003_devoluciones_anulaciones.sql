-- Devoluciones sobre un remito (parciales o totales) y anulación de pagos. Nada se borra: todo es documento propio, inmutable y auditado.
--  · Devolución: repone stock (movimiento 'devolucion'), valorizada al precio y descuento de la venta original.
--    Si el remito fue a cuenta corriente, baja el saldo del cliente; si fue contado, sale como reintegro (efectivo o transferencia).
--  · Anular un pago: el pago deja de contar en el libro (el saldo y la antigüedad vuelven a como estaban) y queda marcado con su motivo.

create table returns (
  id uuid primary key default gen_random_uuid(),
  number bigint not null unique,
  sale_id uuid not null references sales (id),
  client_id uuid references clients (id),
  refund_type pay_type not null,                      -- cuenta: baja el saldo · contado: reintegro
  refund_method pay_method,
  reason text not null check (length(btrim(reason)) > 0),
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  total numeric(14, 2) not null check (total >= 0),
  cost_total numeric(14, 2) not null check (cost_total >= 0),
  balance_after numeric(14, 2),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check ((refund_type = 'cuenta' and client_id is not null and refund_method is null)
      or (refund_type = 'contado' and refund_method is not null))
);
create index returns_sale_idx on returns (sale_id);
create index returns_client_idx on returns (client_id, created_at desc);
create index returns_created_idx on returns (created_at desc);

create table return_items (
  id bigint generated always as identity primary key,
  return_id uuid not null references returns (id),
  sale_item_id bigint not null references sale_items (id),
  product_id uuid not null references products (id),
  product_code text,
  product_name text not null,
  qty integer not null check (qty > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  unit_cost numeric(14, 2) not null check (unit_cost >= 0)
);
create index return_items_return_idx on return_items (return_id);
create index return_items_sale_item_idx on return_items (sale_item_id);

create table payment_voids (
  payment_id uuid primary key references payments (id),
  reason text not null check (length(btrim(reason)) > 0),
  voided_by uuid default auth.uid(),
  voided_at timestamptz not null default now()
);

create trigger returns_immutable before update or delete on returns for each row execute function forbid_change();
create trigger return_items_immutable before update or delete on return_items for each row execute function forbid_change();
create trigger payment_voids_immutable before update or delete on payment_voids for each row execute function forbid_change();

alter table returns enable row level security;
alter table return_items enable row level security;
alter table payment_voids enable row level security;
create policy auth_read on returns for select to authenticated using (true);
create policy auth_read on return_items for select to authenticated using (true);
create policy auth_read on payment_voids for select to authenticated using (true);
revoke all on returns, return_items, payment_voids from anon, authenticated;
grant select on returns, return_items, payment_voids to authenticated;

-- ---------------------------------------------------------------- libro de cuenta corriente
-- Misma forma de siempre. Suma las devoluciones a cuenta (haber) y deja los pagos anulados en 0 (se ven, pero no cuentan).
create or replace view client_ledger with (security_invoker = on) as
  select c.id as client_id,
         (c.opening_date::timestamp at time zone 'America/Argentina/Buenos_Aires') as at,
         c.id as src_id,
         'opening'::text as kind,
         'Saldo inicial'::text as description,
         c.opening_balance as debit,
         0::numeric(14,2) as credit
    from clients c
   where c.opening_balance > 0
  union all
  select s.client_id, s.created_at, s.id, 'sale'::text,
         ('Remito ' || doc_label(s.number))::text,
         s.total::numeric(14,2), 0::numeric(14,2)
    from sales s
   where s.payment_type = 'cuenta'
  union all
  select p.client_id, p.created_at, p.id,
         (case when v.payment_id is null then 'payment' else 'payment_void' end)::text,
         (case when v.payment_id is null then 'Pago · recibo ' || doc_label(p.number) || ' · ' || p.method::text
               else 'Pago anulado · recibo ' || doc_label(p.number) end)::text,
         0::numeric(14,2),
         (case when v.payment_id is null then p.amount else 0 end)::numeric(14,2)
    from payments p left join payment_voids v on v.payment_id = p.id
  union all
  select r.client_id, r.created_at, r.id, 'return'::text,
         ('Devolución ' || doc_label(r.number))::text,
         0::numeric(14,2), r.total::numeric(14,2)
    from returns r
   where r.refund_type = 'cuenta';

-- ---------------------------------------------------------------- crear devolución
-- p_items: [{"sale_item_id": 12, "qty": 1}]. Valoriza al precio y descuento del remito. Para que devolver en partes
-- sume exactamente el total de la venta, el redondeo a peso entero se hace sobre lo acumulado.
create function create_return(p_key uuid, p_sale uuid, p_items jsonb, p_reason text, p_refund_method text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_sale sales;
  v_client clients;
  v_item jsonb;
  v_si sale_items;
  v_qty numeric;
  v_already integer;
  v_ids bigint[];
  v_pids uuid[];
  v_id uuid := gen_random_uuid();
  v_num bigint;
  v_method pay_method;
  v_prev_sub numeric(14, 2);
  v_prev_total numeric(14, 2);
  v_sub numeric(14, 2) := 0;
  v_cost numeric(14, 2) := 0;
  v_total numeric(14, 2);
  v_before numeric(14, 2);
  v_after numeric(14, 2);
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  insert into idempotency_keys (key, kind) values (p_key, 'create_return') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if coalesce(btrim(p_reason), '') = '' then raise exception 'Contanos el motivo de la devolución'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Elegí qué se devuelve'; end if;

  -- Bloquea el remito (dos devoluciones a la vez sobre el mismo remito no se pisan) y, si es a cuenta, al cliente.
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'El remito no existe'; end if;
  if v_sale.client_id is not null then
    select * into v_client from clients where id = v_sale.client_id for update;
  end if;

  select array_agg((e->>'sale_item_id')::bigint) into v_ids from jsonb_array_elements(p_items) e;
  if (select count(distinct x) from unnest(v_ids) x) <> array_length(v_ids, 1) then raise exception 'Hay un repuesto repetido en la devolución'; end if;
  select array_agg(distinct product_id order by product_id) into v_pids from sale_items where id = any (v_ids) and sale_id = p_sale;
  perform 1 from products where id = any (v_pids) order by id for update;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_si from sale_items where id = (v_item->>'sale_item_id')::bigint and sale_id = p_sale;
    if not found then raise exception 'Un repuesto no pertenece a este remito'; end if;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty < 1 or v_qty <> trunc(v_qty) then
      raise exception 'La cantidad de "%" tiene que ser un entero mayor a 0', v_si.product_name;
    end if;
    select coalesce(sum(qty), 0) into v_already from return_items where sale_item_id = v_si.id;
    if v_qty > v_si.qty - v_already then
      raise exception 'De "%" se vendieron % y ya se devolvieron %: no se pueden devolver % más', v_si.product_name, v_si.qty, v_already, v_qty::integer;
    end if;
    v_sub := v_sub + v_si.unit_price * v_qty;
    v_cost := v_cost + v_si.unit_cost * v_qty;
  end loop;

  select coalesce(sum(ri.qty * ri.unit_price), 0) into v_prev_sub from return_items ri join returns r on r.id = ri.return_id where r.sale_id = p_sale;
  select coalesce(sum(total), 0) into v_prev_total from returns where sale_id = p_sale;
  v_total := round((v_prev_sub + v_sub) * (100 - v_sale.discount_pct) / 100, 0) - v_prev_total;

  if v_sale.payment_type = 'contado' then
    begin
      v_method := coalesce(nullif(p_refund_method, ''), v_sale.payment_method::text)::pay_method;
    exception when others then raise exception 'Elegí si el reintegro es en efectivo o transferencia';
    end;
  else
    v_method := null;
  end if;

  if v_sale.payment_type = 'cuenta' then
    select coalesce(balance, 0) into v_before from client_balance where client_id = v_sale.client_id;
    v_after := v_before - v_total;
  end if;

  v_num := next_doc_number('devolucion');
  insert into returns (id, number, sale_id, client_id, refund_type, refund_method, reason, subtotal, total, cost_total, balance_after)
  values (v_id, v_num, p_sale, v_sale.client_id, v_sale.payment_type, v_method, btrim(p_reason), v_sub, v_total, v_cost, v_after);

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_si from sale_items where id = (v_item->>'sale_item_id')::bigint;
    v_qty := (v_item->>'qty')::numeric;
    insert into return_items (return_id, sale_item_id, product_id, product_code, product_name, qty, unit_price, unit_cost)
    values (v_id, v_si.id, v_si.product_id, v_si.product_code, v_si.product_name, v_qty::integer, v_si.unit_price, v_si.unit_cost);
    insert into stock_movements (product_id, qty, type, reason, ref_type, ref_id)
    values (v_si.product_id, v_qty::integer, 'devolucion', 'Devolución ' || doc_label(v_num) || ' · remito ' || doc_label(v_sale.number), 'return', v_id);
  end loop;

  insert into audit_log (action, table_name, record_id, after)
  values ('return_created', 'returns', v_id::text,
          jsonb_build_object('sale_id', p_sale, 'number', doc_label(v_num), 'total', v_total, 'refund_type', v_sale.payment_type, 'reason', btrim(p_reason)));

  v_res := jsonb_build_object('id', v_id, 'number', doc_label(v_num), 'total', v_total, 'refund_type', v_sale.payment_type,
                              'refund_method', v_method, 'balance_after', v_after);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- ---------------------------------------------------------------- anular un pago
create function void_payment(p_key uuid, p_payment uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_pay payments;
  v_after numeric(14, 2);
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  insert into idempotency_keys (key, kind) values (p_key, 'void_payment') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if coalesce(btrim(p_reason), '') = '' then raise exception 'Contanos el motivo de la anulación'; end if;
  select * into v_pay from payments where id = p_payment;
  if not found then raise exception 'El pago no existe'; end if;
  perform 1 from clients where id = v_pay.client_id for update;
  if exists (select 1 from payment_voids where payment_id = p_payment) then raise exception 'Este pago ya está anulado'; end if;

  insert into payment_voids (payment_id, reason) values (p_payment, btrim(p_reason));
  select coalesce(balance, 0) into v_after from client_balance where client_id = v_pay.client_id;

  insert into audit_log (action, table_name, record_id, after)
  values ('payment_voided', 'payments', p_payment::text,
          jsonb_build_object('client_id', v_pay.client_id, 'number', doc_label(v_pay.number), 'amount', v_pay.amount, 'reason', btrim(p_reason)));

  v_res := jsonb_build_object('id', p_payment, 'number', doc_label(v_pay.number), 'amount', v_pay.amount, 'balance_after', v_after);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- ---------------------------------------------------------------- lecturas
-- El remito, ahora con lo ya devuelto de cada ítem y sus devoluciones.
create or replace function get_sale(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', s.id, 'number', doc_label(s.number), 'at', s.created_at,
    'payment_type', s.payment_type, 'payment_method', s.payment_method,
    'discount_pct', s.discount_pct, 'subtotal', s.subtotal, 'total', s.total, 'balance_after', s.balance_after,
    'client', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'phone', c.phone, 'cuit', c.cuit) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('sale_item_id', i.id, 'name', i.product_name, 'brand', i.product_brand, 'code', i.product_code,
                         'qty', i.qty, 'unit_price', i.unit_price,
                         'returned', coalesce((select sum(ri.qty) from return_items ri where ri.sale_item_id = i.id), 0)) order by i.id)
                         from sale_items i where i.sale_id = s.id), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'number', doc_label(r.number), 'at', r.created_at, 'total', r.total) order by r.created_at)
                         from returns r where r.sale_id = s.id), '[]'::jsonb))
    from sales s left join clients c on c.id = s.client_id
   where s.id = p_id
$$;

create function get_return(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', r.id, 'number', doc_label(r.number), 'at', r.created_at, 'reason', r.reason,
    'refund_type', r.refund_type, 'refund_method', r.refund_method,
    'subtotal', r.subtotal, 'total', r.total, 'balance_after', r.balance_after,
    'discount_pct', s.discount_pct,
    'sale', jsonb_build_object('id', s.id, 'number', doc_label(s.number), 'at', s.created_at),
    'client', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'phone', c.phone, 'cuit', c.cuit) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.product_name, 'code', i.product_code, 'qty', i.qty, 'unit_price', i.unit_price) order by i.id)
                         from return_items i where i.return_id = r.id), '[]'::jsonb))
    from returns r join sales s on s.id = r.sale_id left join clients c on c.id = r.client_id
   where r.id = p_id
$$;

create function get_payment(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id, 'number', doc_label(p.number), 'at', p.created_at, 'amount', p.amount, 'method', p.method, 'note', p.note,
    'client', jsonb_build_object('id', c.id, 'name', c.name),
    'voided', case when v.payment_id is null then null else jsonb_build_object('at', v.voided_at, 'reason', v.reason) end)
    from payments p join clients c on c.id = p.client_id left join payment_voids v on v.payment_id = p.id
   where p.id = p_id
$$;

-- ---------------------------------------------------------------- Inicio: ventas netas de devoluciones
-- Lo vendido y su costo del día se calculan netos de lo devuelto ese día.
create or replace function dashboard_sales_series(p_days integer default 7)
returns table (day date, ventas numeric, costo numeric, n integer)
language sql stable security invoker set search_path = public, pg_temp
as $$
  with d as (
    select generate_series(ar_date(now()) - (greatest(least(coalesce(p_days, 7), 90), 1) - 1), ar_date(now()), interval '1 day')::date as day
  )
  select d.day,
         (coalesce((select sum(s.total) from sales s where ar_date(s.created_at) = d.day), 0)
          - coalesce((select sum(r.total) from returns r where ar_date(r.created_at) = d.day), 0))::numeric,
         (coalesce((select sum(s.cost_total) from sales s where ar_date(s.created_at) = d.day), 0)
          - coalesce((select sum(r.cost_total) from returns r where ar_date(r.created_at) = d.day), 0))::numeric,
         (select count(*) from sales s where ar_date(s.created_at) = d.day)::integer
    from d
   order by d.day
$$;

create or replace function dashboard_money()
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
    select (coalesce((select sum(total) from sales where ar_date(created_at) = ar_date(now())), 0)
            - coalesce((select sum(total) from returns where ar_date(created_at) = ar_date(now())), 0)) as ventas,
           (coalesce((select sum(cost_total) from sales where ar_date(created_at) = ar_date(now())), 0)
            - coalesce((select sum(cost_total) from returns where ar_date(created_at) = ar_date(now())), 0)) as costo,
           (select count(*) from sales where ar_date(created_at) = ar_date(now())) as n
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
     where not exists (select 1 from payment_voids v where v.payment_id = p.id)
    union all
    select r.created_at, 'return', r.id,
           ('Devolución ' || doc_label(r.number)),
           coalesce(c.name, 'Mostrador') || ' · ' || case r.refund_type when 'cuenta' then 'baja la cuenta' else 'reintegro ' || coalesce(r.refund_method::text, '') end,
           r.total
      from returns r left join clients c on c.id = r.client_id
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

revoke execute on function create_return(uuid, uuid, jsonb, text, text), void_payment(uuid, uuid, text), get_return(uuid), get_payment(uuid) from public, anon;
grant execute on function create_return(uuid, uuid, jsonb, text, text), void_payment(uuid, uuid, text), get_return(uuid), get_payment(uuid) to authenticated;
