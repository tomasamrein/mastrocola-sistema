-- Presupuestos: documento propio e inmutable, con numeración, snapshot de precios y vigencia de 7 días.
-- Se convierte en venta con create_sale(p_quote_id); el vínculo queda en sales.quote_id (único: no se convierte dos veces).

create table quotes (
  id uuid primary key default gen_random_uuid(),
  number bigint not null unique,
  client_id uuid references clients (id),
  discount_pct numeric(5, 2) not null default 0 check (discount_pct between 0 and 100),
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  total numeric(14, 2) not null check (total >= 0),
  valid_days integer not null default 7 check (valid_days between 1 and 90),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index quotes_created_idx on quotes (created_at desc);
create index quotes_client_idx on quotes (client_id, created_at desc);

create table quote_items (
  id bigint generated always as identity primary key,
  quote_id uuid not null references quotes (id),
  product_id uuid not null references products (id),
  product_code text,
  product_name text not null,
  product_brand text,
  qty integer not null check (qty > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  unit_cost numeric(14, 2) not null check (unit_cost >= 0)
);
create index quote_items_quote_idx on quote_items (quote_id);

create trigger quotes_immutable before update or delete on quotes for each row execute function forbid_change();
create trigger quote_items_immutable before update or delete on quote_items for each row execute function forbid_change();

alter table quotes enable row level security;
alter table quote_items enable row level security;
create policy auth_read on quotes for select to authenticated using (true);
create policy auth_read on quote_items for select to authenticated using (true);
revoke all on quotes, quote_items from anon, authenticated;
grant select on quotes, quote_items to authenticated;

alter table sales add column quote_id uuid unique references quotes (id);

-- Estado: converted (ya es una venta) | expired (pasó la vigencia) | open. Vigencia por días corridos en hora de Buenos Aires.
create view quotes_v with (security_invoker = on) as
  select q.id, q.number, q.client_id, q.discount_pct, q.subtotal, q.total, q.valid_days, q.created_at,
         (ar_date(q.created_at) + q.valid_days) as valid_until,
         s.id as sale_id,
         case when s.id is not null then 'converted'
              when ar_date(now()) > ar_date(q.created_at) + q.valid_days then 'expired'
              else 'open' end as status,
         (ar_date(now()) - ar_date(q.created_at)) as age_days
    from quotes q left join sales s on s.quote_id = q.id;
grant select on quotes_v to authenticated;

-- ---------------------------------------------------------------- crear presupuesto
create function create_quote(p_key uuid, p_client uuid, p_discount numeric, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_ids uuid[];
  v_item jsonb;
  v_p products;
  v_qty numeric;
  v_id uuid := gen_random_uuid();
  v_num bigint;
  v_subtotal numeric(14, 2) := 0;
  v_disc numeric(5, 2) := coalesce(p_discount, 0);
  v_total numeric(14, 2);
  v_client clients;
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  insert into idempotency_keys (key, kind) values (p_key, 'create_quote') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El presupuesto está vacío';
  end if;
  if v_disc < 0 or v_disc > 100 then raise exception 'El descuento tiene que estar entre 0 y 100'; end if;
  if p_client is not null then
    select * into v_client from clients where id = p_client;
    if not found then raise exception 'El cliente no existe'; end if;
    if not v_client.active then raise exception 'El cliente está archivado'; end if;
  end if;

  select array_agg((e->>'product_id')::uuid) into v_ids from jsonb_array_elements(p_items) e;
  if (select count(distinct x) from unnest(v_ids) x) <> array_length(v_ids, 1) then
    raise exception 'Hay un producto repetido en el presupuesto';
  end if;

  -- Validar y sumar antes de pedir el número: un rechazo no quema numeración. No pide stock (se puede presupuestar sin tenerlo).
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    if not found or not v_p.active then raise exception 'Un producto del presupuesto ya no está disponible'; end if;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty < 1 or v_qty <> trunc(v_qty) then
      raise exception 'La cantidad de "%" tiene que ser un entero mayor a 0', v_p.name;
    end if;
    if v_p.price <= 0 then raise exception '"%" no tiene precio cargado', v_p.name; end if;
    v_subtotal := v_subtotal + v_p.price * v_qty;
  end loop;
  v_total := round(v_subtotal * (100 - v_disc) / 100, 0);

  v_num := next_doc_number('presupuesto');
  insert into quotes (id, number, client_id, discount_pct, subtotal, total) values (v_id, v_num, p_client, v_disc, v_subtotal, v_total);
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    insert into quote_items (quote_id, product_id, product_code, product_name, product_brand, qty, unit_price, unit_cost)
    values (v_id, v_p.id, v_p.code, v_p.name, v_p.brand, (v_item->>'qty')::integer, v_p.price, v_p.cost);
  end loop;

  v_res := jsonb_build_object('id', v_id, 'number', doc_label(v_num), 'total', v_total, 'subtotal', v_subtotal, 'discount_pct', v_disc);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- ---------------------------------------------------------------- lecturas
-- Un presupuesto completo. Cada ítem trae el precio del día y el stock actual, para armar la venta.
create function get_quote(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', q.id, 'number', doc_label(q.number), 'at', q.created_at, 'valid_until', q.valid_until, 'valid_days', q.valid_days,
    'status', q.status, 'age_days', q.age_days,
    'sale', case when q.sale_id is null then null else (select jsonb_build_object('id', s.id, 'number', doc_label(s.number)) from sales s where s.id = q.sale_id) end,
    'discount_pct', q.discount_pct, 'subtotal', q.subtotal, 'total', q.total,
    'client', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'phone', c.phone, 'cuit', c.cuit) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                'product_id', i.product_id, 'name', i.product_name, 'brand', i.product_brand, 'code', i.product_code,
                'qty', i.qty, 'unit_price', i.unit_price,
                'current_price', p.price, 'stock', p.stock, 'active', p.active) order by i.id)
              from quote_items i join products p on p.id = i.product_id where i.quote_id = q.id), '[]'::jsonb))
    from quotes_v q left join clients c on c.id = q.client_id
   where q.id = p_id
$$;

-- p_status: all | open | expired | converted. p_q busca por cliente o por número.
create function list_quotes(p_q text default '', p_status text default 'all', p_limit integer default 100, p_offset integer default 0)
returns table (id uuid, number text, at timestamptz, client_id uuid, client_name text, total numeric, status text, age_days integer, valid_until date, sale_number text, total_count bigint)
language sql stable security invoker set search_path = public, extensions, pg_temp
as $$
  select q.id, doc_label(q.number), q.created_at, q.client_id, c.name, q.total, q.status, q.age_days, q.valid_until,
         (select doc_label(s.number) from sales s where s.id = q.sale_id), count(*) over ()
    from quotes_v q left join clients c on c.id = q.client_id
   where (p_status = 'all' or q.status = p_status)
     and (coalesce(btrim(p_q), '') = ''
          or norm_text(coalesce(c.name, 'Mostrador') || ' ' || doc_label(q.number)) like '%' || norm_text(p_q) || '%')
   order by q.created_at desc
   limit least(coalesce(p_limit, 100), 500) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Para el Inicio y la campana: abiertos y los que llevan 3 días o más sin respuesta.
create function quotes_summary() returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'open_count', (select count(*) from quotes_v where status = 'open'),
    'open_total', coalesce((select sum(total) from quotes_v where status = 'open'), 0),
    'stale', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select q.id, doc_label(q.number) as number, coalesce(c.name, 'Mostrador') as client_name, q.total, q.age_days
          from quotes_v q left join clients c on c.id = q.client_id
         where q.status in ('open', 'expired') and q.age_days >= 3
         order by q.created_at limit 6) x), '[]'::jsonb))
$$;

-- ---------------------------------------------------------------- create_sale con presupuesto de origen
drop function create_sale(uuid, uuid, text, text, numeric, jsonb, boolean);

create function create_sale(
  p_key uuid, p_client uuid, p_payment_type text, p_method text, p_discount numeric,
  p_items jsonb, p_allow_over_limit boolean default false, p_quote_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_ids uuid[];
  v_type pay_type;
  v_method pay_method;
  v_client clients;
  v_item jsonb;
  v_p products;
  v_qty numeric;
  v_sale uuid := gen_random_uuid();
  v_num bigint;
  v_label text;
  v_subtotal numeric(14, 2) := 0;
  v_cost numeric(14, 2) := 0;
  v_total numeric(14, 2);
  v_disc numeric(5, 2) := coalesce(p_discount, 0);
  v_before numeric(14, 2) := 0;
  v_after numeric(14, 2);
  v_over boolean := false;
  v_out jsonb := '[]'::jsonb;
  v_quote quotes;
  v_done text;
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  insert into idempotency_keys (key, kind) values (p_key, 'create_sale') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El carrito está vacío';
  end if;
  if v_disc < 0 or v_disc > 100 then raise exception 'El descuento tiene que estar entre 0 y 100'; end if;

  begin
    v_type := p_payment_type::pay_type;
  exception when others then raise exception 'Elegí si es contado o cuenta corriente';
  end;
  if v_type = 'contado' then
    begin
      v_method := p_method::pay_method;
    exception when others then raise exception 'Elegí si se cobró en efectivo o transferencia';
    end;
  else
    v_method := null;
    if p_client is null then raise exception 'Para vender a cuenta corriente elegí el cliente'; end if;
  end if;

  -- Si viene de un presupuesto, se bloquea para que no se convierta dos veces.
  if p_quote_id is not null then
    select * into v_quote from quotes where id = p_quote_id for update;
    if not found then raise exception 'El presupuesto no existe'; end if;
    select doc_label(s.number) into v_done from sales s where s.quote_id = p_quote_id;
    if v_done is not null then raise exception 'Este presupuesto ya se convirtió en la venta %', v_done; end if;
  end if;

  if p_client is not null then
    -- Bloquea al cliente: dos ventas a la vez al mismo cliente no pisan el cálculo del límite.
    select * into v_client from clients where id = p_client for update;
    if not found then raise exception 'El cliente no existe'; end if;
    if not v_client.active then raise exception 'El cliente está archivado'; end if;
  end if;

  select array_agg((e->>'product_id')::uuid order by (e->>'product_id')::uuid) into v_ids from jsonb_array_elements(p_items) e;
  if (select count(distinct x) from unnest(v_ids) x) <> array_length(v_ids, 1) then
    raise exception 'Hay un producto repetido en la venta';
  end if;
  perform 1 from products where id = any (v_ids) order by id for update;   -- orden fijo = sin deadlocks

  -- Validar y calcular antes de pedir el número, así un rechazo no quema numeración.
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    if not found or not v_p.active then raise exception 'Un producto del carrito ya no está disponible'; end if;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty < 1 or v_qty <> trunc(v_qty) then
      raise exception 'La cantidad de "%" tiene que ser un entero mayor a 0', v_p.name;
    end if;
    if v_p.stock < v_qty then
      raise exception 'No hay stock suficiente de "%": quedan %', v_p.name, v_p.stock;
    end if;
    if v_p.price <= 0 then
      raise exception '"%" no tiene precio cargado', v_p.name;
    end if;
    v_subtotal := v_subtotal + v_p.price * v_qty;
    v_cost := v_cost + v_p.cost * v_qty;
  end loop;

  v_total := round(v_subtotal * (100 - v_disc) / 100, 0);

  if v_type = 'cuenta' then
    select balance into v_before from client_balance where client_id = p_client;
    v_before := coalesce(v_before, 0);
    v_after := v_before + v_total;
    if v_client.credit_limit > 0 and v_after > v_client.credit_limit then
      v_over := true;
      if not coalesce(p_allow_over_limit, false) then
        raise exception 'Con esta venta % pasa su límite de crédito', v_client.name
          using hint = 'credit_limit_exceeded', detail = jsonb_build_object('limit', v_client.credit_limit, 'after', v_after, 'balance', v_before)::text;
      end if;
    end if;
  elsif p_client is not null then
    select balance into v_before from client_balance where client_id = p_client;
    v_after := coalesce(v_before, 0);
  end if;

  v_num := next_doc_number('remito');
  v_label := doc_label(v_num);

  insert into sales (id, number, client_id, payment_type, payment_method, discount_pct, subtotal, total, cost_total, balance_after, quote_id)
  values (v_sale, v_num, p_client, v_type, v_method, v_disc, v_subtotal, v_total, v_cost, v_after, p_quote_id);

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    insert into sale_items (sale_id, product_id, product_code, product_name, product_brand, aisle, qty, unit_price, unit_cost)
    values (v_sale, v_p.id, v_p.code, v_p.name, v_p.brand, (select aisle from shelves where code = v_p.shelf), v_qty::integer, v_p.price, v_p.cost);
    insert into stock_movements (product_id, qty, type, reason, ref_type, ref_id)
    values (v_p.id, -v_qty::integer, 'venta', 'Remito ' || v_label, 'sale', v_sale);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'product_id', v_p.id, 'name', v_p.name, 'qty', v_qty::integer, 'unit_price', v_p.price,
      'stock_after', v_p.stock - v_qty::integer, 'min_stock', v_p.min_stock));
  end loop;

  if v_over then
    insert into audit_log (action, table_name, record_id, after)
    values ('sale_over_limit', 'sales', v_sale::text,
            jsonb_build_object('client_id', p_client, 'limit', v_client.credit_limit, 'balance_after', v_after, 'total', v_total));
  end if;

  v_res := jsonb_build_object('id', v_sale, 'number', v_label, 'total', v_total, 'subtotal', v_subtotal,
                              'discount_pct', v_disc, 'balance_after', v_after, 'over_limit', v_over, 'items', v_out);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

revoke execute on function create_sale(uuid, uuid, text, text, numeric, jsonb, boolean, uuid), create_quote(uuid, uuid, numeric, jsonb),
  get_quote(uuid), list_quotes(text, text, integer, integer), quotes_summary() from public, anon;
grant execute on function create_sale(uuid, uuid, text, text, numeric, jsonb, boolean, uuid), create_quote(uuid, uuid, numeric, jsonb),
  get_quote(uuid), list_quotes(text, text, integer, integer), quotes_summary() to authenticated;
