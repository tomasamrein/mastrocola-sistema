-- Clientes (talleres) con cuenta corriente.
-- Saldo = libro (client_ledger), nunca un campo guardado. Los pagos se imputan al débito más viejo (FIFO).
-- credit_limit = 0 significa "sin límite definido": no genera alertas.
-- Hoy el libro solo tiene el saldo inicial; ventas y pagos se suman a la vista cuando existan.

create table clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  city text,
  phone text,
  cuit text check (cuit is null or cuit ~ '^\d{11}$'),
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),
  opening_balance numeric(14,2) not null default 0 check (opening_balance >= 0),
  opening_date date not null default ar_date(now()),
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index clients_name_key on clients (lower(btrim(name)));

alter table clients enable row level security;
create policy auth_read on clients for select to authenticated using (true);
revoke all on clients from anon, authenticated;
grant select on clients to authenticated;

-- Auditoría de límite de crédito y saldo inicial.
create function clients_audit() returns trigger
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
  return new;
end $$;
create trigger clients_audit after update on clients for each row execute function clients_audit();

-- Libro de cuenta corriente: una fila por movimiento. debit = el cliente debe más; credit = pagó o se le devolvió.
create view client_ledger with (security_invoker = on) as
  select c.id as client_id,
         (c.opening_date::timestamp at time zone 'America/Argentina/Buenos_Aires') as at,
         c.id as src_id,
         'opening'::text as kind,
         'Saldo inicial'::text as description,
         c.opening_balance as debit,
         0::numeric(14,2) as credit
    from clients c
   where c.opening_balance > 0;

create view client_balance with (security_invoker = on) as
  select c.id as client_id,
         coalesce(sum(l.debit), 0) - coalesce(sum(l.credit), 0) as balance
    from clients c
    left join client_ledger l on l.client_id = c.id
   group by c.id;

-- Cada débito con lo que todavía queda sin pagar (FIFO: los créditos cubren primero los más viejos).
create view client_open_debits with (security_invoker = on) as
  with d as (
    select client_id, at, src_id, debit,
           sum(debit) over (partition by client_id order by at, src_id rows between unbounded preceding and current row) as cum
      from client_ledger where debit > 0
  ), c as (
    select client_id, sum(credit) as credits from client_ledger group by client_id
  )
  select d.client_id, d.at, d.src_id,
         greatest(least(d.debit, d.cum - coalesce(c.credits, 0)), 0)::numeric(14,2) as unpaid,
         (ar_date(now()) - ar_date(d.at)) as age_days
    from d left join c using (client_id);

-- Antigüedad de la deuda en tramos 0-15, 16-30, 31-60 y más de 60 días.
create function client_aging(p_id uuid)
returns table (d0_15 numeric, d16_30 numeric, d31_60 numeric, d60_plus numeric)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select coalesce(sum(unpaid) filter (where age_days <= 15), 0),
         coalesce(sum(unpaid) filter (where age_days between 16 and 30), 0),
         coalesce(sum(unpaid) filter (where age_days between 31 and 60), 0),
         coalesce(sum(unpaid) filter (where age_days > 60), 0)
    from client_open_debits where client_id = p_id and unpaid > 0
$$;

-- Lista de clientes con saldo, deuda vencida y si pasó el límite.
-- p_filter: all | debt | overdue | over
create function list_clients(p_q text default '', p_filter text default 'all', p_limit integer default 100, p_offset integer default 0)
returns table (id uuid, name text, city text, phone text, cuit text, credit_limit numeric, balance numeric,
               overdue numeric, oldest_days integer, over_limit boolean, active boolean, total_count bigint)
language sql stable security invoker set search_path = public, extensions, pg_temp
as $$
  with debt_days as (
    select coalesce(nullif((select settings->>'debt_days' from business limit 1), '')::int, 30) as n
  ), lst as (
    select c.id, c.name, c.city, c.phone, c.cuit, c.credit_limit, b.balance,
           coalesce((select sum(o.unpaid) from client_open_debits o where o.client_id = c.id and o.unpaid > 0 and o.age_days > (select n from debt_days)), 0) as overdue,
           (select max(o.age_days) from client_open_debits o where o.client_id = c.id and o.unpaid > 0) as oldest_days,
           (c.credit_limit > 0 and b.balance > c.credit_limit) as over_limit,
           c.active
      from clients c join client_balance b on b.client_id = c.id
     where c.active
       and (coalesce(btrim(p_q), '') = ''
            or norm_text(c.name || ' ' || coalesce(c.city, '') || ' ' || coalesce(c.cuit, '')) like '%' || norm_text(p_q) || '%')
  )
  select r.*, count(*) over ()
    from lst r
   where case p_filter
           when 'debt' then r.balance > 0
           when 'overdue' then r.overdue > 0
           when 'over' then r.over_limit
           else true end
   order by r.balance desc, r.name
   limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
$$;

-- Alta y edición. p_id null = alta.
create function upsert_client(p_id uuid, p_data jsonb) returns jsonb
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
    raise exception 'Ya existe un cliente con ese nombre';
  end;
  return to_jsonb(v_row);
end $$;

grant select on client_ledger, client_balance, client_open_debits to authenticated;
revoke execute on function client_aging(uuid), list_clients(text, text, integer, integer), upsert_client(uuid, jsonb) from public, anon;
grant execute on function client_aging(uuid), list_clients(text, text, integer, integer), upsert_client(uuid, jsonb) to authenticated;
