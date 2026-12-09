-- Códigos de barras propios para productos que no traen uno (ni del fabricante ni de un diccionario).
-- Usan una entrada fija del diccionario ("Código propio", prefijo MAS): MAS-001, MAS-002… (Code 39, se leen con el lector).
insert into dictionary (name, prefix) values ('Código propio', 'MAS') on conflict do nothing;

-- Da el siguiente código propio a los productos que todavía no tienen código. Devuelve cuál recibió cada uno.
create function assign_own_codes(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_dict uuid;
  v_id uuid;
  v_code text;
  v_codes jsonb := '[]'::jsonb;
begin
  if coalesce(array_length(p_ids, 1), 0) > 1000 then raise exception 'Máximo 1000 productos por vez'; end if;
  select id into v_dict from dictionary where prefix = 'MAS' and active;
  if v_dict is null then
    insert into dictionary (name, prefix) values ('Código propio', 'MAS') on conflict do nothing;
    select id into v_dict from dictionary where prefix = 'MAS' and active;
  end if;
  if v_dict is null then raise exception 'No se pudo preparar la serie de códigos propios'; end if;
  for v_id in select id from products where id = any(p_ids) and active and code is null order by name_key, seq loop
    update products set dictionary_id = v_dict where id = v_id returning code into v_code;
    v_codes := v_codes || jsonb_build_array(jsonb_build_object('id', v_id, 'code', v_code));
  end loop;
  return jsonb_build_object('assigned', jsonb_array_length(v_codes), 'codes', v_codes);
end $$;

revoke execute on function assign_own_codes(uuid[]) from public, anon;
grant execute on function assign_own_codes(uuid[]) to authenticated;
