-- La entrada del diccionario se reconoce sin importar mayúsculas ni tildes ("correa elastica" = "Correa elástica"),
-- igual que lo avisa la pantalla de importación.
create or replace function import_products(p_key uuid, p_rows jsonb, p_update_prices boolean default true, p_supplier_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_row jsonb;
  v_n integer;
  v_name text; v_brand text; v_ean text; v_ref text; v_shelf text;
  v_price numeric; v_cost numeric; v_min integer; v_stock integer;
  v_type text; v_vehicle text; v_measure numeric; v_equiv text; v_dict_name text; v_dict uuid;
  v_key text;
  v_p products;
  v_new products;
  v_found boolean;
  v_changed boolean;
  v_created integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_noprice integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_constraint text;
  v_msg text;
begin
  insert into idempotency_keys (key, kind) values (p_key, 'import_products') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Las filas tienen que ser una lista'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'Máximo 1000 filas por tanda'; end if;
  if p_supplier_id is not null and not exists (select 1 from suppliers where id = p_supplier_id) then
    raise exception 'El proveedor no existe';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_n := coalesce(nullif(v_row->>'row', '')::integer, 0);
    begin
      v_name := regexp_replace(btrim(coalesce(v_row->>'name', '')), '\s+', ' ', 'g');
      if v_name = '' then raise exception 'Falta el nombre del producto'; end if;
      v_brand := nullif(btrim(coalesce(v_row->>'brand', '')), '');
      v_ean := nullif(btrim(coalesce(v_row->>'ean', '')), '');
      v_ref := nullif(btrim(coalesce(v_row->>'internal_ref', '')), '');
      v_shelf := nullif(upper(btrim(coalesce(v_row->>'shelf', ''))), '');
      if v_shelf is not null and not exists (select 1 from shelves where code = v_shelf) then
        raise exception 'La estantería % no existe', v_shelf;
      end if;
      v_type := lower(nullif(regexp_replace(btrim(coalesce(v_row->>'part_type', '')), '\s+', ' ', 'g'), ''));
      v_vehicle := nullif(regexp_replace(btrim(coalesce(v_row->>'vehicle', '')), '\s+', ' ', 'g'), '');
      v_equiv := nullif(regexp_replace(btrim(coalesce(v_row->>'equiv_code', '')), '\s+', ' ', 'g'), '');
      v_measure := nullif(v_row->>'measure_mm', '')::numeric;
      if v_measure < 0 or v_measure >= 10 then raise exception 'La medida tiene que estar entre 0 y 10 mm'; end if;
      v_price := nullif(v_row->>'price', '')::numeric;
      v_cost := nullif(v_row->>'cost', '')::numeric;
      v_min := nullif(v_row->>'min_stock', '')::integer;
      v_stock := nullif(v_row->>'stock', '')::integer;
      if v_price < 0 or v_cost < 0 or v_min < 0 or v_stock < 0 then
        raise exception 'No puede haber valores negativos';
      end if;

      v_dict_name := nullif(btrim(coalesce(v_row->>'dictionary', '')), '');
      v_dict := null;
      if v_dict_name is not null then
        select id into v_dict from dictionary where norm_text(name) = norm_text(v_dict_name) and active;
      end if;

      v_key := norm_text(v_name) || '|' || norm_text(v_brand);
      v_found := false;
      if v_ean is not null then
        select * into v_p from products where ean = v_ean;
        v_found := found;
      end if;
      if not v_found and v_ref is not null and v_measure is not null then
        select * into v_p from products where lower(internal_ref) = lower(v_ref) and measure_mm = v_measure limit 1;
        v_found := found;
      end if;
      if not v_found and p_supplier_id is not null and v_ref is not null then
        select * into v_p from products
         where supplier_id = p_supplier_id and lower(internal_ref) = lower(v_ref) and brand is not distinct from v_brand
         limit 1;
        v_found := found;
      end if;
      if not v_found then
        select * into v_p from products where name_key = v_key;
        v_found := found;
      end if;

      if v_found then
        v_changed := false;
        if p_update_prices and v_price is not null and v_price <> v_p.price then
          update products set price = v_price where id = v_p.id; v_changed := true;
        end if;
        if v_cost is not null and v_cost <> v_p.cost then
          update products set cost = v_cost where id = v_p.id; v_changed := true;
        end if;
        if p_supplier_id is not null and v_p.supplier_id is null then
          update products set supplier_id = p_supplier_id where id = v_p.id; v_changed := true;
        end if;
        if v_dict is not null and v_p.dictionary_id is null then
          update products set dictionary_id = v_dict where id = v_p.id; v_changed := true;
        end if;
        if v_shelf is not null and v_shelf is distinct from v_p.shelf then
          update products set shelf = v_shelf where id = v_p.id; v_changed := true;
        end if;
        if v_ean is not null and v_ean is distinct from v_p.ean then
          update products set ean = v_ean where id = v_p.id; v_changed := true;
        end if;
        if v_ref is not null and v_ref is distinct from v_p.internal_ref then
          update products set internal_ref = v_ref where id = v_p.id; v_changed := true;
        end if;
        if (v_type is not null and v_type is distinct from v_p.part_type)
           or (v_vehicle is not null and v_vehicle is distinct from v_p.vehicle)
           or (v_measure is not null and v_measure is distinct from v_p.measure_mm)
           or (v_equiv is not null and v_equiv is distinct from v_p.equiv_code) then
          update products set part_type = coalesce(v_type, part_type), vehicle = coalesce(v_vehicle, vehicle),
                              measure_mm = coalesce(v_measure, measure_mm), equiv_code = coalesce(v_equiv, equiv_code)
           where id = v_p.id;
          v_changed := true;
        end if;
        if v_min is not null and v_min <> v_p.min_stock then
          update products set min_stock = v_min where id = v_p.id; v_changed := true;
        end if;
        if v_changed then v_updated := v_updated + 1; else v_unchanged := v_unchanged + 1; end if;
      else
        insert into products (name, brand, shelf, ean, internal_ref, min_stock, cost, price, part_type, vehicle, measure_mm, equiv_code, supplier_id, dictionary_id)
        values (v_name, v_brand, v_shelf, v_ean, v_ref, coalesce(v_min, 0), coalesce(v_cost, 0), coalesce(v_price, 0),
                v_type, v_vehicle, v_measure, v_equiv, p_supplier_id, v_dict)
        returning * into v_new;
        if coalesce(v_price, 0) = 0 then v_noprice := v_noprice + 1; end if;
        if coalesce(v_stock, 0) > 0 then
          insert into stock_movements (product_id, qty, type, reason, ref_type)
          values (v_new.id, v_stock, 'ajuste', 'Carga inicial', 'adjustment');
        end if;
        v_created := v_created + 1;
      end if;
    exception
      when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        v_msg := case when v_constraint = 'products_ean_key'
                      then 'Ese código del fabricante ya lo tiene otro producto'
                      when v_constraint = 'products_ref_measure_key'
                      then 'Ya existe un producto con ese código y esa medida'
                      else 'Ya existe un producto con ese nombre y marca' end;
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_n, 'message', v_msg));
      when others then
        get stacked diagnostics v_msg = message_text;
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_n, 'message', v_msg));
    end;
  end loop;

  v_res := jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged,
                              'without_price', v_noprice, 'errors', v_errors);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

revoke execute on function import_products(uuid, jsonb, boolean, uuid) from public, anon;
grant execute on function import_products(uuid, jsonb, boolean, uuid) to authenticated;
