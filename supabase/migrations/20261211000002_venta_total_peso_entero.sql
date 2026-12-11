-- El total de la venta se redondea a peso entero (half-up), igual que applyDiscount en el navegador.
create or replace function create_sale(
  p_key uuid, p_client uuid, p_payment_type text, p_method text, p_discount numeric,
  p_items jsonb, p_allow_over_limit boolean default false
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

  insert into sales (id, number, client_id, payment_type, payment_method, discount_pct, subtotal, total, cost_total, balance_after)
  values (v_sale, v_num, p_client, v_type, v_method, v_disc, v_subtotal, v_total, v_cost, v_after);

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


revoke execute on function create_sale(uuid, uuid, text, text, numeric, jsonb, boolean) from public, anon;
grant execute on function create_sale(uuid, uuid, text, text, numeric, jsonb, boolean) to authenticated;
