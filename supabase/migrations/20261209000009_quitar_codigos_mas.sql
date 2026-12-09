-- Los códigos propios salen siempre del diccionario por tipo de producto (CE-001…). Se retira la serie MAS-001…:
-- los 71 productos que la recibieron vuelven a "sin clasificar" y se clasifican después en su entrada del diccionario.
-- Para poder deshacer un código hace falta un permiso explícito (app.allow_code_reset): un código ya asignado no se cambia
-- desde la app porque puede estar impreso en una etiqueta.
create or replace function products_before_write() returns trigger
language plpgsql set search_path = public, extensions, pg_temp
as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.brand := nullif(btrim(coalesce(new.brand, '')), '');
  new.ean := nullif(btrim(coalesce(new.ean, '')), '');
  new.internal_ref := nullif(btrim(coalesce(new.internal_ref, '')), '');
  new.part_type := lower(nullif(regexp_replace(btrim(coalesce(new.part_type, '')), '\s+', ' ', 'g'), ''));
  new.vehicle := nullif(regexp_replace(btrim(coalesce(new.vehicle, '')), '\s+', ' ', 'g'), '');
  new.equiv_code := nullif(regexp_replace(btrim(coalesce(new.equiv_code, '')), '\s+', ' ', 'g'), '');

  -- El código solo se genera al asignar el diccionario, y después no cambia (ya puede estar impreso en una etiqueta).
  if tg_op = 'INSERT' then
    new.code := null;
    if new.dictionary_id is not null then new.code := dictionary_next_code(new.dictionary_id); end if;
  else
    new.code := old.code;
    if new.dictionary_id is distinct from old.dictionary_id then
      if old.code is not null then
        if coalesce(current_setting('app.allow_code_reset', true), 'off') <> 'on' then
          raise exception 'Este producto ya tiene su código (%): no se puede cambiar de diccionario', old.code;
        end if;
        new.code := null;
      end if;
      if new.dictionary_id is not null then new.code := dictionary_next_code(new.dictionary_id); end if;
    end if;
  end if;

  new.name_key := norm_text(new.name) || '|' || norm_text(new.brand);
  new.search_text := norm_text(concat_ws(' ', new.code, new.name, new.brand, new.shelf, new.ean, new.internal_ref,
    new.part_type, new.vehicle, new.equiv_code,
    case when new.measure_mm is null then null when new.measure_mm = 0 then 'std'
         else replace(to_char(new.measure_mm, 'FM0.00'), '.', ',') end));
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.seq is distinct from old.seq then
      raise exception 'El número interno del producto no se puede cambiar';
    end if;
    if new.stock is distinct from old.stock
       and coalesce(current_setting('app.allow_stock_write', true), 'off') <> 'on' then
      raise exception 'El stock no se edita directo: se cambia con un ingreso, una venta o un ajuste';
    end if;
  elsif new.stock <> 0 then
    raise exception 'El stock inicial se carga con un ajuste, no al crear el producto';
  end if;
  return new;
end $$;

do $mas$
declare v_dict uuid;
begin
  select id into v_dict from dictionary where prefix = 'MAS';
  if v_dict is not null then
    perform set_config('app.allow_code_reset', 'on', true);
    update products set dictionary_id = null where dictionary_id = v_dict;
    perform set_config('app.allow_code_reset', 'off', true);
    delete from dictionary where id = v_dict;
  end if;
end $mas$;

drop function if exists assign_own_codes(uuid[]);
