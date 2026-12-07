-- Eliminar productos. Regla: nada con historia se borra.
-- Si el producto nunca tuvo movimientos ni documentos, se elimina de verdad.
-- Si tiene historia (conteos, ingresos, ventas), se archiva: deja de verse en la lista pero el historial queda intacto.
create or replace function delete_products(p_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_row products%rowtype;
  v_deleted int := 0;
  v_archived int := 0;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'No elegiste ningún producto'; end if;
  if cardinality(p_ids) > 1000 then raise exception 'Se pueden eliminar hasta 1000 productos por vez'; end if;

  for v_id in select distinct unnest(p_ids) loop
    select * into v_row from products where id = v_id and active for update;
    if not found then continue; end if;
    begin
      delete from products where id = v_id;
      insert into audit_log (action, table_name, record_id, before)
        values ('product_delete', 'products', v_id::text,
                jsonb_build_object('code', v_row.code, 'name', v_row.name, 'brand', v_row.brand, 'price', v_row.price, 'stock', v_row.stock));
      v_deleted := v_deleted + 1;
    exception when foreign_key_violation then
      update products set active = false where id = v_id;
      v_archived := v_archived + 1;
    end;
  end loop;

  return jsonb_build_object('deleted', v_deleted, 'archived', v_archived);
end $$;

revoke execute on function delete_products(uuid[]) from public, anon;
grant execute on function delete_products(uuid[]) to authenticated;
