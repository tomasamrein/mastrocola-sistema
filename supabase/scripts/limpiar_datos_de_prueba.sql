-- Limpieza de datos de prueba (tests e2e y ejemplos). NO es una migración: se corre una sola vez, a mano, en el editor SQL.
-- Borra: productos y clientes cuyo nombre empieza con "zqx" + el cliente de ejemplo "Taller Rodriguez", y TODOS los
-- remitos, pagos, presupuestos, devoluciones, anulaciones y resúmenes de cuenta (hoy son todos de prueba). Reinicia la numeración de esos documentos.
-- NO toca: los productos reales, su libro de stock, los ingresos, el catálogo de proveedores, ni los usuarios.
-- Todo ocurre en una sola transacción con verificaciones: si algo no cierra, se deshace entero.
do $$
declare
  v_pids uuid[]; v_cids uuid[];
  v_real_products int; v_real_movs int; v_real_clients int;
begin
  -- coalesce: sin coincidencias, array_agg da NULL y "x <> all (NULL)" no es verdadero (anularía los controles de abajo).
  select coalesce(array_agg(id), '{}') into v_pids from products where name ilike 'zqx%';
  select coalesce(array_agg(id), '{}') into v_cids from clients where name ilike 'zqx%' or name = 'Taller Rodriguez';
  select count(*) into v_real_products from products where name not ilike 'zqx%';
  select count(*) into v_real_movs from stock_movements where product_id <> all (v_pids);
  select count(*) into v_real_clients from clients where id <> all (v_cids);

  -- Seguridad: si hay un documento con productos o clientes reales, no se borra nada.
  if exists (select 1 from sale_items where product_id <> all (v_pids)) then raise exception 'Hay ventas con productos reales: no borro nada'; end if;
  if exists (select 1 from quote_items where product_id <> all (v_pids)) then raise exception 'Hay presupuestos con productos reales: no borro nada'; end if;
  if exists (select 1 from sales where client_id is not null and client_id <> all (v_cids)) then raise exception 'Hay ventas de clientes reales: no borro nada'; end if;
  if exists (select 1 from payments where client_id <> all (v_cids)) then raise exception 'Hay pagos de clientes reales: no borro nada'; end if;
  if exists (select 1 from statements where client_id <> all (v_cids)) then raise exception 'Hay resúmenes de clientes reales: no borro nada'; end if;

  alter table payment_voids disable trigger payment_voids_immutable;
  alter table return_items disable trigger return_items_immutable;
  alter table returns disable trigger returns_immutable;
  alter table payments disable trigger payments_immutable;
  alter table sale_items disable trigger sale_items_immutable;
  alter table sales disable trigger sales_immutable;
  alter table quote_items disable trigger quote_items_immutable;
  alter table quotes disable trigger quotes_immutable;
  alter table stock_movements disable trigger stock_movements_immutable;
  alter table audit_log disable trigger audit_log_immutable;
  alter table statements disable trigger statements_immutable;

  delete from statements;
  delete from payment_voids;
  delete from return_items;
  delete from returns;
  delete from payments;
  delete from sale_items;
  delete from sales;
  delete from quote_items;
  delete from quotes;
  delete from stock_movements where product_id = any (v_pids);
  delete from audit_log where table_name in ('sales', 'returns', 'payments', 'quotes')
     or (table_name = 'products' and record_id in (select unnest(v_pids)::text))
     or (table_name = 'clients' and record_id in (select unnest(v_cids)::text));
  delete from products where id = any (v_pids);
  delete from clients where id = any (v_cids);
  delete from idempotency_keys where kind in ('create_sale', 'create_return', 'void_payment', 'register_payment', 'create_quote', 'create_statement');
  update doc_counters set last_number = 0 where doc_type in ('remito', 'presupuesto', 'recibo', 'devolucion', 'resumen');

  alter table payment_voids enable trigger payment_voids_immutable;
  alter table return_items enable trigger return_items_immutable;
  alter table returns enable trigger returns_immutable;
  alter table payments enable trigger payments_immutable;
  alter table sale_items enable trigger sale_items_immutable;
  alter table sales enable trigger sales_immutable;
  alter table quote_items enable trigger quote_items_immutable;
  alter table quotes enable trigger quotes_immutable;
  alter table stock_movements enable trigger stock_movements_immutable;
  alter table audit_log enable trigger audit_log_immutable;
  alter table statements enable trigger statements_immutable;

  -- Lo real tiene que haber quedado intacto.
  if (select count(*) from products) <> v_real_products then raise exception 'Cambió la cantidad de productos reales'; end if;
  if (select count(*) from stock_movements) <> v_real_movs then raise exception 'Cambió el libro de stock real'; end if;
  if (select count(*) from clients) <> v_real_clients then raise exception 'Cambió la cantidad de clientes reales'; end if;
end $$;
