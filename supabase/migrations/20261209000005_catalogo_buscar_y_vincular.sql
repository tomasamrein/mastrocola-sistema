-- Catálogo de proveedores: buscar por nombre/código y vincular el código de barras escaneado al pasarlo al depósito.
-- Caso típico: Bramco no trae códigos de barras en su lista, pero el envase sí. Se escanea el envase, se busca el
-- artículo en el catálogo por nombre o código y queda guardado con su proveedor y el código de barras del envase.

-- ---------------------------------------------------------------- búsqueda por texto
-- Todas las palabras tienen que aparecer en el nombre, la marca o el código del proveedor. Mínimo 3 letras.
create function search_catalog(p_q text)
returns table (
  id uuid, supplier_id uuid, supplier text, code text, brand text, name text, ean text, cost numeric, product_id uuid
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with t as (select array_remove(string_to_array(lower(btrim(coalesce(p_q, ''))), ' '), '') as w)
  select ci.id, ci.supplier_id, s.name, ci.code, ci.brand, ci.name, ci.ean, ci.cost,
         (select p.id from products p where p.catalog_item_id = ci.id and p.active limit 1)
    from t
    join catalog_items ci on cardinality(t.w) > 0 and length(array_to_string(t.w, '')) >= 3
     and not exists (
       select 1 from unnest(t.w) x
        where strpos(lower(ci.name), x) = 0 and strpos(ci.code_key, x) = 0 and strpos(lower(coalesce(ci.brand, '')), x) = 0)
    join suppliers s on s.id = ci.supplier_id
   where auth.uid() is not null
   order by ci.name, s.name, ci.code
   limit 30
$$;

-- ---------------------------------------------------------------- pasar al depósito, con el código de barras escaneado
drop function adopt_catalog_item(uuid);
create function adopt_catalog_item(p_catalog_id uuid, p_ean text default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  c catalog_items;
  v_sup text;
  v_p products;
  v_name text;
  v_ean text := nullif(btrim(coalesce(p_ean, '')), '');
  v_created boolean := false;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  if v_ean is not null and v_ean !~ '^[0-9]{8,14}$' then raise exception 'El código de barras debe tener entre 8 y 14 números'; end if;
  select * into c from catalog_items where id = p_catalog_id for update;
  if not found then raise exception 'Ese producto ya no está en el catálogo'; end if;
  select name into v_sup from suppliers where id = c.supplier_id;

  select * into v_p from products where catalog_item_id = c.id and active limit 1;
  if not found and c.ean is not null then
    select * into v_p from products where ean = c.ean;
  end if;
  if not found then
    select * into v_p from products
     where supplier_id = c.supplier_id and lower(internal_ref) = c.code_key and brand is not distinct from c.brand limit 1;
  end if;

  if found then
    if v_p.supplier_id is null then
      update products set supplier_id = c.supplier_id, catalog_item_id = c.id,
                          cost = case when v_p.cost = 0 then coalesce(c.cost, 0) else v_p.cost end
       where id = v_p.id;
    end if;
  else
    v_name := c.name;
    if exists (select 1 from products where name_key = norm_text(v_name) || '|' || norm_text(c.brand)) then
      v_name := v_name || ' · ' || c.code;
    end if;
    if v_ean is not null and c.ean is null and exists (select 1 from products where ean = v_ean) then
      raise exception 'Ese código de barras ya pertenece a otro producto';
    end if;
    insert into products (name, brand, ean, internal_ref, supplier_id, cost, catalog_item_id, stocked)
    values (v_name, c.brand, coalesce(c.ean, v_ean), c.code, c.supplier_id, coalesce(c.cost, 0), c.id, false)
    returning * into v_p;
    v_created := true;
  end if;

  -- el producto todavía no tiene código de barras: queda el del envase escaneado
  if v_ean is not null and v_p.ean is null then
    if exists (select 1 from products where ean = v_ean and id <> v_p.id) then
      raise exception 'Ese código de barras ya pertenece a otro producto';
    end if;
    update products set ean = v_ean where id = v_p.id;
  end if;

  return jsonb_build_object('id', v_p.id, 'supplier', coalesce((select name from suppliers where id = v_p.supplier_id), v_sup), 'created', v_created);
end $$;

revoke execute on function search_catalog(text), adopt_catalog_item(uuid, text) from public, anon;
grant execute on function search_catalog(text), adopt_catalog_item(uuid, text) to authenticated;
