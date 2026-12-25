-- Ajustes: datos del negocio (salen en cada documento), reglas (días para marcar deuda vencida, factor del pedido sugerido,
-- leyenda al pie de los documentos) e historial de cambios (audit_log) legible.

-- ---------------------------------------------------------------- guardar el negocio (validado y auditado)
create function update_business(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_old business;
  v_new business;
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_cuit text := nullif(regexp_replace(coalesce(p_data->>'cuit', ''), '\D', '', 'g'), '');
  v_debt int;
  v_factor numeric;
  v_footer text := btrim(coalesce(p_data->>'doc_footer', ''));
  v_settings jsonb;
begin
  if auth.uid() is null then raise exception 'Necesitás iniciar sesión'; end if;
  if v_name = '' then raise exception 'El nombre del negocio no puede quedar vacío'; end if;
  if length(v_name) > 80 then raise exception 'El nombre del negocio es muy largo'; end if;
  if v_cuit is not null and length(v_cuit) <> 11 then raise exception 'El CUIT tiene que tener 11 números'; end if;
  if length(v_footer) > 200 then raise exception 'La leyenda del pie es muy larga (máximo 200 caracteres)'; end if;

  begin
    v_debt := coalesce(nullif(p_data->>'debt_days', '')::int, 30);
    v_factor := coalesce(nullif(p_data->>'reorder_factor', '')::numeric, 2);
  exception when others then
    raise exception 'Revisá los números de las reglas';
  end;
  if v_debt not between 1 and 365 then raise exception 'Los días para marcar una deuda vencida van de 1 a 365'; end if;
  if v_factor < 1 or v_factor > 10 then raise exception 'El factor del pedido sugerido va de 1 a 10'; end if;

  select * into v_old from business where id = 1 for update;
  v_settings := v_old.settings || jsonb_build_object('debt_days', v_debt, 'reorder_factor', v_factor, 'doc_footer', v_footer);

  update business set
    name = v_name,
    owner_name = nullif(btrim(coalesce(p_data->>'owner_name', '')), ''),
    cuit = v_cuit,
    tax_condition = nullif(btrim(coalesce(p_data->>'tax_condition', '')), ''),
    address = nullif(btrim(coalesce(p_data->>'address', '')), ''),
    phone = nullif(btrim(coalesce(p_data->>'phone', '')), ''),
    email = nullif(btrim(coalesce(p_data->>'email', '')), ''),
    settings = v_settings,
    updated_at = now()
  where id = 1
  returning * into v_new;

  if to_jsonb(v_old) - 'updated_at' is distinct from to_jsonb(v_new) - 'updated_at' then
    insert into audit_log (action, table_name, record_id, before, after)
    values ('business_update', 'business', '1', to_jsonb(v_old) - 'updated_at', to_jsonb(v_new) - 'updated_at');
  end if;

  return to_jsonb(v_new);
end $$;

-- Las escrituras pasan solo por update_business.
revoke update on business from authenticated;

-- ---------------------------------------------------------------- historial de cambios
create function list_audit(p_action text default 'all', p_limit integer default 50, p_offset integer default 0)
returns table (id bigint, at timestamptz, action text, table_name text, record_id text, subject text, before jsonb, after jsonb, total_count bigint)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select a.id, a.at, a.action, a.table_name, a.record_id,
         case a.table_name
           when 'products' then coalesce((select p.name from products p where p.id::text = a.record_id), a.before->>'name')
           when 'clients' then (select c.name from clients c where c.id::text = a.record_id)
           when 'sales' then (select 'Remito ' || doc_label(s.number) from sales s where s.id::text = a.record_id)
           when 'returns' then 'Devolución ' || (a.after->>'number')
           when 'payments' then 'Recibo ' || (a.after->>'number')
           when 'business' then 'Datos del negocio'
         end,
         a.before, a.after, count(*) over ()
    from audit_log a
   where p_action = 'all'
      or (p_action = 'prices' and a.action = 'price_change')
      or (p_action = 'stock' and a.action in ('stock_adjust', 'product_delete', 'shelf_move', 'product_update'))
      or (p_action = 'clients' and a.action in ('credit_limit_change', 'opening_balance_change', 'sale_over_limit'))
      or (p_action = 'documents' and a.action in ('return_created', 'payment_voided'))
      or (p_action = 'business' and a.action = 'business_update')
   order by a.at desc, a.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
$$;

revoke execute on function update_business(jsonb), list_audit(text, integer, integer) from public, anon;
grant execute on function update_business(jsonb), list_audit(text, integer, integer) to authenticated;
