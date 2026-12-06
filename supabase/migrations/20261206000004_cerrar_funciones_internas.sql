-- Las funciones internas (triggers y numeración) no deben poder llamarse desde la API.
-- Solo las RPC pensadas para la app (search_products, upsert_product, adjust_stock, ...) quedan expuestas.
revoke execute on function next_doc_number(text) from public, anon, authenticated;
revoke execute on function products_audit() from public, anon, authenticated;
revoke execute on function stock_movements_after_insert() from public, anon, authenticated;

-- Hacia adelante: toda función nueva nace sin permiso; cada migración otorga lo que corresponda.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
