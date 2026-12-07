-- Filtro "archivados": permite ver los productos archivados para poder restaurarlos.
create or replace function search_products(
  p_q text default '',
  p_status text default 'all',
  p_shelf text default null,
  p_sort text default 'name',
  p_dir text default 'asc',
  p_limit integer default 100,
  p_offset integer default 0,
  p_include_inactive boolean default false
) returns table (
  id uuid, code text, ean text, internal_ref text, name text, brand text, shelf text,
  min_stock integer, cost numeric, price numeric, stock integer, counted boolean, status text,
  active boolean, exact boolean, total_count bigint
)
language plpgsql stable set search_path = public, extensions, pg_temp
as $$
declare
  v_q text := norm_text(p_q);
  v_raw text := btrim(coalesce(p_q, ''));
  v_where text := 'true';
  v_tok text;
  v_order text;
  v_dir text := case when lower(coalesce(p_dir, 'asc')) = 'desc' then 'desc' else 'asc' end;
  v_exact text := 'false';
  v_exact_order text := '';
  v_status text := $s$(case when p.counted_at is null then 'uncounted' when p.stock <= 0 then 'out' when p.stock <= p.min_stock then 'low' else 'ok' end)$s$;
begin
  p_limit := least(greatest(coalesce(p_limit, 100), 1), 500);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  -- 'archived' muestra solo los archivados; el resto, solo los activos (salvo p_include_inactive)
  if coalesce(p_status, 'all') = 'archived' then v_where := v_where || ' and not p.active';
  elsif not p_include_inactive then v_where := v_where || ' and p.active'; end if;

  if p_shelf = '-' then
    v_where := v_where || ' and p.shelf is null';
  elsif coalesce(p_shelf, '') <> '' then
    v_where := v_where || format(' and p.shelf = %L', p_shelf);
  end if;

  for v_tok in select t from unnest(string_to_array(v_q, ' ')) as t where t <> '' loop
    v_where := v_where || format(
      ' and p.search_text like %L',
      '%' || replace(replace(replace(v_tok, '\', '\\'), '%', '\%'), '_', '\_') || '%');
  end loop;

  v_where := v_where || case coalesce(p_status, 'all')
    when 'uncounted' then ' and p.counted_at is null'
    when 'out'   then ' and p.counted_at is not null and p.stock <= 0'
    when 'low'   then ' and p.counted_at is not null and p.stock > 0 and p.stock <= p.min_stock'
    when 'alert' then ' and p.counted_at is not null and p.stock <= p.min_stock'
    when 'ok'    then ' and p.counted_at is not null and p.stock > p.min_stock'
    else '' end;

  v_order := case coalesce(p_sort, 'name')
    when 'code' then 'p.seq'
    when 'shelf' then 'p.shelf'
    when 'stock' then 'p.stock'
    when 'price' then 'p.price'
    when 'margin' then '(case when p.price > 0 then (p.price - p.cost) / p.price end)'
    when 'status' then '(case when p.counted_at is null then 3 when p.stock <= 0 then 0 when p.stock <= p.min_stock then 1 else 2 end)'
    else 'p.name_key' end;

  if v_raw <> '' then
    v_exact := format('(p.code = %L or p.ean = %L or p.internal_ref = %L)', upper(v_raw), v_raw, v_raw);
    v_exact_order := v_exact || ' desc, ';
  end if;

  return query execute format($f$
    select p.id, p.code, p.ean, p.internal_ref, p.name, p.brand, p.shelf, p.min_stock, p.cost, p.price,
           p.stock, (p.counted_at is not null), %s, p.active, %s, count(*) over ()
      from products p
     where %s
     order by %s%s %s nulls last, p.seq
     limit %s offset %s
  $f$, v_status, v_exact, v_where, v_exact_order, v_order, v_dir, p_limit, p_offset);
end $$;

revoke execute on function search_products(text, text, text, text, text, integer, integer, boolean) from public, anon;
grant execute on function search_products(text, text, text, text, text, integer, integer, boolean) to authenticated;
