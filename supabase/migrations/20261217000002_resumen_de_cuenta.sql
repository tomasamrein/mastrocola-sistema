-- Resumen de cuenta: documento numerado (tipo 'resumen') con el snapshot de los últimos 60 días, el saldo y la antigüedad de la deuda.
-- Vista previa (preview_statement) no consume número; create_statement numera, es idempotente y deja el documento inmutable.

create table statements (
  id uuid primary key default gen_random_uuid(),
  number bigint not null unique,
  client_id uuid not null references clients (id),
  balance numeric(14, 2) not null,
  previous_balance numeric(14, 2) not null,
  buckets jsonb not null,
  rows jsonb not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index statements_client_idx on statements (client_id, created_at desc);
create trigger statements_immutable before update or delete on statements for each row execute function forbid_change();
alter table statements enable row level security;
create policy auth_read on statements for select to authenticated using (true);
revoke all on statements from anon, authenticated;
grant select on statements to authenticated;

-- Arma el contenido del resumen (sin numerar). Saldo corrido sobre todo el libro; se muestran los últimos 60 días.
create function build_statement(p_client uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  with led as (
    select l.at, l.src_id, l.kind, l.description, l.debit, l.credit,
           sum(l.debit - l.credit) over (order by l.at, l.src_id) as balance
      from client_ledger l where l.client_id = p_client
  ), win as (
    select * from led where at >= now() - interval '60 days'
  )
  select jsonb_build_object(
    'balance', coalesce((select balance from led order by at desc, src_id desc limit 1), 0),
    'previous_balance', coalesce((select balance from led where at < now() - interval '60 days' order by at desc, src_id desc limit 1), 0),
    'buckets', (select jsonb_build_object('d0_15', a.d0_15, 'd16_30', a.d16_30, 'd31_60', a.d31_60, 'd60_plus', a.d60_plus) from client_aging(p_client) a),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'kind', kind, 'description', description, 'debit', debit, 'credit', credit, 'balance', balance) order by at, src_id) from win), '[]'::jsonb))
$$;

create function preview_statement(p_client uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select build_statement(p_client) || jsonb_build_object('client', jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'phone', c.phone, 'cuit', c.cuit))
    from clients c where c.id = p_client
$$;

create function create_statement(p_key uuid, p_client uuid) returns jsonb
language plpgsql volatile security invoker set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_client clients;
  v_id uuid := gen_random_uuid();
  v_num bigint;
  v_doc jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  insert into idempotency_keys (key, kind) values (p_key, 'create_statement') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  -- Bloquea al cliente: el resumen no se arma mientras se registra una venta o un pago.
  select * into v_client from clients where id = p_client for update;
  if not found then raise exception 'El cliente no existe'; end if;

  v_doc := build_statement(p_client);
  v_num := next_doc_number('resumen');
  insert into statements (id, number, client_id, balance, previous_balance, buckets, rows)
  values (v_id, v_num, p_client, (v_doc->>'balance')::numeric, (v_doc->>'previous_balance')::numeric, v_doc->'buckets', v_doc->'rows');

  v_res := jsonb_build_object('id', v_id, 'number', doc_label(v_num));
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end
$$;

create function get_statement(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', s.id, 'number', doc_label(s.number), 'at', s.created_at, 'balance', s.balance,
    'previous_balance', s.previous_balance, 'buckets', s.buckets, 'rows', s.rows,
    'client', jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'phone', c.phone, 'cuit', c.cuit))
    from statements s join clients c on c.id = s.client_id where s.id = p_id
$$;

create function client_statements(p_client uuid, p_limit integer default 10)
returns table (id uuid, number text, at timestamptz, balance numeric)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select s.id, doc_label(s.number), s.created_at, s.balance
    from statements s where s.client_id = p_client order by s.created_at desc limit greatest(least(coalesce(p_limit, 10), 50), 1)
$$;

revoke execute on function build_statement(uuid), preview_statement(uuid), create_statement(uuid, uuid), get_statement(uuid), client_statements(uuid, integer) from public, anon;
grant execute on function build_statement(uuid), preview_statement(uuid), create_statement(uuid, uuid), get_statement(uuid), client_statements(uuid, integer) to authenticated;
