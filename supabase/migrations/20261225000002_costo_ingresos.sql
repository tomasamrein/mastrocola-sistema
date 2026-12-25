-- Costo de compra en cada ingreso de mercadería.
--  · stock_movements.unit_cost: snapshot del costo unitario de esa compra (solo ingresos; null = no se informó).
--  · receive_goods acepta "unit_cost" por renglón (opcional). Si viene, queda en el movimiento y pasa a ser el costo
--    del producto (último costo, como el prototipo). El cambio de costo lo audita el trigger products_audit.
--  · Devuelve, por renglón, el costo anterior y el nuevo para avisar subas grandes.
--  · Métricas: compras en pesos del período.

alter table stock_movements add column unit_cost numeric(14, 2) check (unit_cost is null or unit_cost >= 0);

create or replace function receive_goods(p_key uuid, p_items jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_batch uuid := gen_random_uuid();
  v_item jsonb;
  v_p products;
  v_qty numeric;
  v_cost numeric;
  v_ids uuid[];
  v_num bigint;
  v_label text;
  v_reason text;
  v_out jsonb := '[]'::jsonb;
  v_units integer := 0;
  v_total numeric := 0;
begin
  insert into idempotency_keys (key, kind) values (p_key, 'receive_goods') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay productos para ingresar';
  end if;

  select array_agg((e->>'product_id')::uuid order by (e->>'product_id')::uuid) into v_ids
    from jsonb_array_elements(p_items) e;
  if (select count(distinct x) from unnest(v_ids) x) <> array_length(v_ids, 1) then
    raise exception 'Hay un producto repetido en el ingreso';
  end if;
  perform 1 from products where id = any (v_ids) order by id for update;

  v_num := next_doc_number('ingreso');
  v_label := (select pos_number from business where id = 1) || '-' || lpad(v_num::text, 8, '0');
  v_reason := 'Ingreso ' || v_label || coalesce(' · ' || nullif(btrim(p_note), ''), '');

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    if not found then raise exception 'Producto inexistente en el ingreso'; end if;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty < 1 or v_qty <> trunc(v_qty) then
      raise exception 'La cantidad de "%" tiene que ser un entero mayor a 0', v_p.name;
    end if;
    v_cost := nullif(v_item->>'unit_cost', '')::numeric;
    if v_cost is not null and v_cost < 0 then
      raise exception 'El costo de "%" no puede ser negativo', v_p.name;
    end if;
    v_cost := round(v_cost, 2);

    insert into stock_movements (product_id, qty, type, reason, ref_type, ref_id, unit_cost)
    values (v_p.id, v_qty::integer, 'ingreso', v_reason, 'goods_receipt', v_batch, v_cost);
    if v_cost is not null and v_cost is distinct from v_p.cost then
      update products set cost = v_cost where id = v_p.id;
    end if;

    v_units := v_units + v_qty::integer;
    v_total := v_total + coalesce(v_cost, 0) * v_qty;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'product_id', v_p.id, 'code', v_p.code, 'name', v_p.name,
      'before', v_p.stock, 'after', v_p.stock + v_qty::integer,
      'cost_before', v_p.cost, 'cost_after', coalesce(v_cost, v_p.cost)));
  end loop;

  v_res := jsonb_build_object('number', v_label, 'products', jsonb_array_length(p_items), 'units', v_units,
                              'total_cost', v_total, 'items', v_out);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- Métricas: compras del período (lo que se informó con costo) y unidades ingresadas sin costo.
create or replace function metrics_period(p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  with s as (select * from sales where ar_date(created_at) between p_from and p_to),
  r as (select * from returns where ar_date(created_at) between p_from and p_to),
  p as (select * from payments pa where ar_date(pa.created_at) between p_from and p_to
          and not exists (select 1 from payment_voids v where v.payment_id = pa.id)),
  i as (select * from stock_movements m where m.type = 'ingreso' and ar_date(m.created_at) between p_from and p_to),
  t as (
    select coalesce((select sum(total) from s), 0) - coalesce((select sum(total) from r), 0) as ventas,
           coalesce((select sum(cost_total) from s), 0) - coalesce((select sum(cost_total) from r), 0) as costo,
           (select count(*) from s) as n,
           coalesce((select sum(total) from s where payment_type = 'contado'), 0) as contado,
           coalesce((select sum(total) from s where payment_type = 'cuenta'), 0) as cuenta,
           coalesce((select sum(total) from r where refund_type = 'contado'), 0) as reintegros,
           coalesce((select sum(amount) from p), 0) as cobros,
           coalesce((select sum(qty * unit_cost) from i where unit_cost is not null), 0) as compras
  )
  select jsonb_build_object(
    'ventas', ventas, 'costo', costo, 'ganancia', ventas - costo,
    'margen', case when ventas > 0 then round((ventas - costo) / ventas * 100, 1) else 0 end,
    'n', n, 'ticket', case when n > 0 then round(ventas / n, 2) else 0 end,
    'contado', contado, 'cuenta', cuenta, 'cobros', cobros, 'reintegros', reintegros,
    'entra', contado + cobros - reintegros,
    'compras', compras,
    'ingreso_unidades', coalesce((select sum(qty) from i), 0),
    'ingreso_sin_costo', coalesce((select sum(qty) from i where unit_cost is null), 0))
  from t
$$;
