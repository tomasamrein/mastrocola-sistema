-- Mueve al catálogo lo que antes entraba "oculto" en products (lista de Arcore, sin proveedor, sin movimientos ni
-- clasificación) y lo saca de products. Es un cambio de datos: se aplica aparte del esquema.
do $move$
declare
  v_sup uuid;
begin
  if exists (select 1 from products p where not p.stocked and p.supplier_id is null and p.dictionary_id is null
                and p.internal_ref is not null and not exists (select 1 from stock_movements m where m.product_id = p.id)) then
    v_sup := ensure_supplier('Arcore');
    insert into catalog_items (supplier_id, code, brand, name, ean, cost)
    select distinct on (lower(btrim(p.internal_ref)), lower(btrim(coalesce(p.brand, ''))))
           v_sup, p.internal_ref, p.brand, p.name, case when p.ean ~ '^[0-9]{8,14}$' then p.ean end, case when p.cost > 0 then p.cost end
      from products p
     where not p.stocked and p.supplier_id is null and p.dictionary_id is null and p.internal_ref is not null
       and not exists (select 1 from stock_movements m where m.product_id = p.id)
     order by lower(btrim(p.internal_ref)), lower(btrim(coalesce(p.brand, ''))), p.seq
    on conflict do nothing;
    delete from products p
     where not p.stocked and p.supplier_id is null and p.dictionary_id is null and p.internal_ref is not null
       and not exists (select 1 from stock_movements m where m.product_id = p.id);
  end if;
end $move$;
