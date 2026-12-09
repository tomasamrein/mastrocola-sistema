-- Mueve varios productos a una estantería de una sola vez (o los deja sin ubicación con p_shelf null).
-- El historial de cada cambio lo registra el trigger de auditoría como 'shelf_move'.
create or replace function move_products_to_shelf(p_ids uuid[], p_shelf text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_shelf text := nullif(upper(btrim(coalesce(p_shelf, ''))), '');
  v_moved integer;
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'No hay productos elegidos'; end if;
  if array_length(p_ids, 1) > 1000 then raise exception 'Máximo 1000 productos por vez'; end if;
  if v_shelf is not null and not exists (select 1 from shelves where code = v_shelf) then
    raise exception 'La estantería % no existe', v_shelf;
  end if;
  update products set shelf = v_shelf
   where id = any(p_ids) and active and shelf is distinct from v_shelf;
  get diagnostics v_moved = row_count;
  return jsonb_build_object('moved', v_moved, 'unchanged', array_length(p_ids, 1) - v_moved);
end $$;

revoke execute on function move_products_to_shelf(uuid[], text) from public, anon;
grant execute on function move_products_to_shelf(uuid[], text) to authenticated;
