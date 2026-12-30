-- Eliminar clientes. Misma regla que en productos: nada con historia se borra.
-- Sin ventas, pagos, presupuestos, resúmenes ni saldo inicial, se elimina de verdad.
-- Con historia se archiva (active = false): deja de verse en la lista y en los totales, pero su cuenta corriente queda intacta y se puede restaurar.
-- Si tiene saldo (debe o tiene a favor) hay que confirmarlo con p_allow_balance: archivado, su deuda deja de sumar en "te deben".
create function delete_client(p_id uuid, p_allow_balance boolean default false)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_row clients;
  v_balance numeric(14, 2);
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  -- El bloqueo espera a una venta o un pago en curso sobre el mismo cliente.
  select * into v_row from clients where id = p_id for update;
  if not found then raise exception 'El cliente no existe'; end if;
  if not v_row.active then return jsonb_build_object('result', 'archived'); end if;

  select coalesce(balance, 0) into v_balance from client_balance where client_id = p_id;
  if v_balance <> 0 and not coalesce(p_allow_balance, false) then
    raise exception 'La cuenta de este cliente tiene saldo. Revisala y volvé a intentar.' using hint = 'client_has_balance';
  end if;

  -- El saldo inicial es parte del libro: no se borra aunque no haya documentos.
  if v_row.opening_balance = 0 then
    begin
      delete from clients where id = p_id;
      insert into audit_log (action, table_name, record_id, before)
        values ('client_delete', 'clients', p_id::text,
                jsonb_build_object('name', v_row.name, 'city', v_row.city, 'phone', v_row.phone, 'cuit', v_row.cuit,
                                   'credit_limit', v_row.credit_limit, 'notes', v_row.notes));
      return jsonb_build_object('result', 'deleted');
    exception when foreign_key_violation then null;
    end;
  end if;

  update clients set active = false where id = p_id;
  return jsonb_build_object('result', 'archived');
end $$;

-- Archivar y restaurar quedan en el historial de cambios.
create or replace function clients_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.credit_limit is distinct from old.credit_limit then
    insert into audit_log (action, table_name, record_id, before, after)
    values ('credit_limit_change', 'clients', new.id::text, jsonb_build_object('credit_limit', old.credit_limit), jsonb_build_object('credit_limit', new.credit_limit));
  end if;
  if new.opening_balance is distinct from old.opening_balance or new.opening_date is distinct from old.opening_date then
    insert into audit_log (action, table_name, record_id, before, after)
    values ('opening_balance_change', 'clients', new.id::text,
            jsonb_build_object('opening_balance', old.opening_balance, 'opening_date', old.opening_date),
            jsonb_build_object('opening_balance', new.opening_balance, 'opening_date', new.opening_date));
  end if;
  if new.active is distinct from old.active then
    insert into audit_log (action, table_name, record_id, before, after)
    values (case when new.active then 'client_restore' else 'client_archive' end, 'clients', new.id::text,
            jsonb_build_object('active', old.active), jsonb_build_object('active', new.active));
  end if;
  return new;
end $$;

-- Alta con el nombre de un archivado: avisa que está archivado en vez de un "ya existe" que no se ve en la lista.
create or replace function upsert_client(p_id uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_row clients;
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_cuit text := nullif(regexp_replace(coalesce(p_data->>'cuit', ''), '\D', '', 'g'), '');
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;
  if p_id is null and v_name = '' then raise exception 'Falta el nombre del cliente'; end if;
  if p_data ? 'name' and v_name = '' then raise exception 'Falta el nombre del cliente'; end if;
  if v_cuit is not null and v_cuit !~ '^\d{11}$' then raise exception 'El CUIT tiene que tener 11 números'; end if;
  if coalesce((p_data->>'credit_limit')::numeric, 0) < 0 then raise exception 'El límite de crédito no puede ser negativo'; end if;
  if coalesce((p_data->>'opening_balance')::numeric, 0) < 0 then raise exception 'El saldo inicial no puede ser negativo'; end if;

  begin
    if p_id is null then
      insert into clients (name, city, phone, cuit, credit_limit, opening_balance, opening_date, notes)
      values (v_name, nullif(btrim(p_data->>'city'), ''), nullif(btrim(p_data->>'phone'), ''), v_cuit,
              coalesce(nullif(p_data->>'credit_limit', '')::numeric, 0),
              coalesce(nullif(p_data->>'opening_balance', '')::numeric, 0),
              coalesce(nullif(p_data->>'opening_date', '')::date, ar_date(now())),
              nullif(btrim(p_data->>'notes'), ''))
      returning * into v_row;
    else
      update clients set
        name = case when p_data ? 'name' then v_name else name end,
        city = case when p_data ? 'city' then nullif(btrim(p_data->>'city'), '') else city end,
        phone = case when p_data ? 'phone' then nullif(btrim(p_data->>'phone'), '') else phone end,
        cuit = case when p_data ? 'cuit' then v_cuit else cuit end,
        credit_limit = case when p_data ? 'credit_limit' then coalesce(nullif(p_data->>'credit_limit', '')::numeric, 0) else credit_limit end,
        opening_balance = case when p_data ? 'opening_balance' then coalesce(nullif(p_data->>'opening_balance', '')::numeric, 0) else opening_balance end,
        opening_date = case when p_data ? 'opening_date' then coalesce(nullif(p_data->>'opening_date', '')::date, opening_date) else opening_date end,
        notes = case when p_data ? 'notes' then nullif(btrim(p_data->>'notes'), '') else notes end,
        active = case when p_data ? 'active' then (p_data->>'active')::boolean else active end
       where id = p_id
      returning * into v_row;
      if not found then raise exception 'El cliente no existe'; end if;
    end if;
  exception when unique_violation then
    if exists (select 1 from clients where lower(btrim(name)) = lower(v_name) and not active) then
      raise exception 'Ya hay un cliente archivado con ese nombre. Buscalo en "Archivados" y restauralo.';
    end if;
    raise exception 'Ya existe un cliente con ese nombre';
  end;
  return to_jsonb(v_row);
end $$;

-- Filtro 'archived': muestra solo los archivados; el resto, solo los activos.
create or replace function list_clients(p_q text default '', p_filter text default 'all', p_limit integer default 100, p_offset integer default 0, p_idle_days integer default 30)
returns table (id uuid, name text, city text, phone text, cuit text, credit_limit numeric, balance numeric,
               overdue numeric, oldest_days integer, over_limit boolean, active boolean, last_purchase_days integer, total_count bigint)
language sql stable security invoker set search_path = public, extensions, pg_temp
as $$
  with debt_days as (
    select coalesce(nullif((select settings->>'debt_days' from business limit 1), '')::int, 30) as n
  ), lst as (
    select c.id, c.name, c.city, c.phone, c.cuit, c.credit_limit, b.balance,
           coalesce((select sum(o.unpaid) from client_open_debits o where o.client_id = c.id and o.unpaid > 0 and o.age_days > (select n from debt_days)), 0) as overdue,
           (select max(o.age_days) from client_open_debits o where o.client_id = c.id and o.unpaid > 0) as oldest_days,
           (c.credit_limit > 0 and b.balance > c.credit_limit) as over_limit,
           c.active,
           (select ar_date(now()) - ar_date(max(s.created_at)) from sales s where s.client_id = c.id) as last_purchase_days
      from clients c join client_balance b on b.client_id = c.id
     where c.active = (coalesce(p_filter, 'all') <> 'archived')
       and (coalesce(btrim(p_q), '') = ''
            or norm_text(c.name || ' ' || coalesce(c.city, '') || ' ' || coalesce(c.cuit, '')) like '%' || norm_text(p_q) || '%')
  )
  select r.*, count(*) over ()
    from lst r
   where case p_filter
           when 'debt' then r.balance > 0
           when 'overdue' then r.overdue > 0
           when 'over' then r.over_limit
           when 'idle' then r.last_purchase_days is null or r.last_purchase_days > greatest(coalesce(p_idle_days, 30), 1)
           else true end
   order by case when p_filter = 'idle' then coalesce(r.last_purchase_days, 100000) end desc nulls last, r.balance desc, r.name
   limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
$$;

-- Historial: suma eliminar, archivar y restaurar clientes (el nombre del eliminado sale de lo guardado).
create or replace function list_audit(p_action text default 'all', p_limit integer default 50, p_offset integer default 0)
returns table (id bigint, at timestamptz, action text, table_name text, record_id text, subject text, before jsonb, after jsonb, total_count bigint)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select a.id, a.at, a.action, a.table_name, a.record_id,
         case a.table_name
           when 'products' then coalesce((select p.name from products p where p.id::text = a.record_id), a.before->>'name')
           when 'clients' then coalesce((select c.name from clients c where c.id::text = a.record_id), a.before->>'name')
           when 'sales' then (select 'Remito ' || doc_label(s.number) from sales s where s.id::text = a.record_id)
           when 'returns' then 'Devolución ' || (a.after->>'number')
           when 'payments' then 'Recibo ' || (a.after->>'number')
           when 'business' then 'Datos del negocio'
           when 'categories' then coalesce(a.after->>'name', a.before->>'name', 'Rubros')
         end,
         a.before, a.after, count(*) over ()
    from audit_log a
   where p_action = 'all'
      or (p_action = 'prices' and a.action = 'price_change')
      or (p_action = 'stock' and a.action in ('stock_adjust', 'product_delete', 'shelf_move', 'product_update', 'category_rename', 'category_delete', 'category_assign'))
      or (p_action = 'clients' and a.action in ('credit_limit_change', 'opening_balance_change', 'sale_over_limit', 'client_delete', 'client_archive', 'client_restore'))
      or (p_action = 'documents' and a.action in ('return_created', 'payment_voided'))
      or (p_action = 'business' and a.action = 'business_update')
   order by a.at desc, a.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
$$;

revoke execute on function delete_client(uuid, boolean) from public, anon;
grant execute on function delete_client(uuid, boolean) to authenticated;
