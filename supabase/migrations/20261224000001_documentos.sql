-- Documentos: una sola lista con todo lo emitido (remitos, presupuestos, recibos, devoluciones y resúmenes de cuenta).
-- Solo lectura: cada documento se abre con su propia lectura (get_sale, get_quote, get_payment, get_return, get_statement).

create view documents_v with (security_invoker = true) as
  select 'remito'::text as kind, s.id, s.number, s.created_at as at, s.client_id, s.total,
         s.payment_type::text as status, s.payment_method::text as method
    from sales s
  union all
  select 'presupuesto', q.id, q.number, q.created_at, q.client_id, q.total, q.status, null
    from quotes_v q
  union all
  select 'recibo', p.id, p.number, p.created_at, p.client_id, p.amount,
         case when exists (select 1 from payment_voids v where v.payment_id = p.id) then 'anulado' else 'vigente' end,
         p.method::text
    from payments p
  union all
  select 'devolucion', r.id, r.number, r.created_at, r.client_id, r.total, r.refund_type::text, r.refund_method::text
    from returns r
  union all
  select 'resumen', st.id, st.number, st.created_at, st.client_id, st.balance, 'emitido', null
    from statements st;

grant select on documents_v to authenticated;

-- Texto con el que se busca: tipo, número con formato y cliente ('Mostrador' si no tiene).
create function document_kind_label(p_kind text) returns text
language sql immutable set search_path = pg_catalog
as $$
  select case p_kind when 'remito' then 'Remito' when 'presupuesto' then 'Presupuesto' when 'recibo' then 'Recibo'
                     when 'devolucion' then 'Devolución' when 'resumen' then 'Resumen de cuenta' else p_kind end
$$;

-- Lista paginada + cantidad por tipo (con la misma búsqueda) para los chips.
-- Búsqueda: cada palabra tiene que aparecer (en cualquier orden) en tipo + número + cliente.
create function list_documents(p_q text default '', p_kind text default 'all', p_limit integer default 50, p_offset integer default 0)
returns jsonb
language sql stable security invoker set search_path = public, extensions, pg_temp
as $$
  with words as (
    select w from regexp_split_to_table(norm_text(p_q), ' ') w where w <> ''
  ),
  base as (
    select d.*, doc_label(d.number) as label, c.name as client_name
      from documents_v d left join clients c on c.id = d.client_id
     where not exists (
       select 1 from words
        where norm_text(document_kind_label(d.kind) || ' ' || doc_label(d.number) || ' ' || coalesce(c.name, 'Mostrador'))
              not like '%' || words.w || '%')
  ),
  filtered as (select * from base where p_kind = 'all' or kind = p_kind),
  page as (
    select * from filtered order by at desc, number desc
     limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', kind, 'id', id, 'number', label, 'at', at, 'client_id', client_id, 'client_name', client_name,
        'total', total, 'status', status, 'method', method) order by at desc, number desc) from page), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'counts', jsonb_build_object(
      'all', (select count(*) from base),
      'remito', (select count(*) from base where kind = 'remito'),
      'presupuesto', (select count(*) from base where kind = 'presupuesto'),
      'recibo', (select count(*) from base where kind = 'recibo'),
      'devolucion', (select count(*) from base where kind = 'devolucion'),
      'resumen', (select count(*) from base where kind = 'resumen')))
$$;

revoke execute on function document_kind_label(text), list_documents(text, text, integer, integer) from public, anon;
grant execute on function document_kind_label(text), list_documents(text, text, integer, integer) to authenticated;
