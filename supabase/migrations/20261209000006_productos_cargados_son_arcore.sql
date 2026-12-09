-- Los productos que ya estaban cargados y contados antes del catálogo (71) eran de Arcore pero quedaron sin proveedor.
-- Se los asigna a Arcore y se los vincula a su fila del catálogo (si no estaba, se crea con los datos del producto).
-- Idempotente: solo toca productos activos sin proveedor y sin fila de catálogo.
do $arcore$
declare
  v_sup uuid := ensure_supplier('Arcore');
  p record;
  v_ci uuid;
  v_cost numeric;
  v_n integer := 0;
begin
  for p in
    select * from products where active and supplier_id is null and catalog_item_id is null and nullif(btrim(internal_ref), '') is not null
  loop
    v_ci := null;
    -- 1) misma fila de Arcore por código y marca
    select id into v_ci from catalog_items
     where supplier_id = v_sup and code_key = lower(btrim(p.internal_ref)) and brand_key is not distinct from lower(btrim(coalesce(p.brand, '')))
     limit 1;
    -- 2) si no, la que tiene el mismo nombre y marca (el nombre del producto puede traer " · código" agregado)
    if v_ci is null then
      select id into v_ci from catalog_items
       where supplier_id = v_sup and lower(name) = lower(split_part(p.name, ' · ', 1)) and lower(coalesce(brand, '')) = lower(coalesce(p.brand, ''))
       limit 1;
    end if;
    -- 3) si no está, se crea con los datos del producto (sin precio de lista: el producto tenía costo 0)
    if v_ci is null then
      insert into catalog_items (supplier_id, code, brand, name, ean, cost)
      values (v_sup, btrim(p.internal_ref), nullif(btrim(coalesce(p.brand, '')), ''), split_part(p.name, ' · ', 1),
              case when p.ean ~ '^[0-9]{8,14}$' then p.ean end, null)
      on conflict (supplier_id, code_key, brand_key) do nothing
      returning id into v_ci;
      if v_ci is null then
        select id into v_ci from catalog_items
         where supplier_id = v_sup and code_key = lower(btrim(p.internal_ref)) and brand_key is not distinct from lower(btrim(coalesce(p.brand, '')));
      end if;
    end if;
    select cost into v_cost from catalog_items where id = v_ci;
    update products set supplier_id = v_sup, catalog_item_id = v_ci,
                        cost = case when cost = 0 then coalesce(v_cost, 0) else cost end
     where id = p.id;
    v_n := v_n + 1;
  end loop;
  raise notice 'Productos asignados a Arcore: %', v_n;
end $arcore$;
