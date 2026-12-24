-- Importar compras desde Excel: reconoce cada código de la planilla del proveedor contra los productos activos.
-- Busca por código de barras (ean), código propio (code) o código del proveedor (internal_ref, sin distinguir mayúsculas).
-- Un código puede devolver varios productos (mismo código en dos proveedores): la pantalla lo marca como ambiguo.
create function match_purchase_codes(p_codes text[])
returns table (query text, matched text, id uuid, code text, name text, shelf text, stock integer, counted boolean,
               cost numeric, price numeric, supplier text)
language sql stable security invoker set search_path = public, pg_temp
as $$
  with q as (select distinct btrim(c) as query from unnest(p_codes) c where btrim(coalesce(c, '')) <> '')
  select q.query,
         case when p.ean = q.query then 'ean' when upper(p.code) = upper(q.query) then 'code' else 'ref' end,
         p.id, p.code, p.name, p.shelf, p.stock, p.counted_at is not null, p.cost, p.price, s.name
    from q
    join products p on p.active and (p.ean = q.query or upper(p.code) = upper(q.query) or upper(p.internal_ref) = upper(q.query))
    left join suppliers s on s.id = p.supplier_id
   order by q.query, p.name
$$;

revoke execute on function match_purchase_codes(text[]) from public, anon;
grant execute on function match_purchase_codes(text[]) to authenticated;
