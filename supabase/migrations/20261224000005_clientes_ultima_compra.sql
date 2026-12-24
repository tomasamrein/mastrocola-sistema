-- Clientes: días desde la última compra y filtro "sin comprar" (hace más de p_idle_days días, o nunca compró).
drop function list_clients(text, text, integer, integer);

create function list_clients(p_q text default '', p_filter text default 'all', p_limit integer default 100, p_offset integer default 0, p_idle_days integer default 30)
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
           when 'idle' then r.last_purchase_days is null or r.last_purchase_days > greatest(coalesce(p_idle_days, 30), 1)
           else true end
   order by case when p_filter = 'idle' then coalesce(r.last_purchase_days, 100000) end desc nulls last, r.balance desc, r.name
   limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
$$;

revoke execute on function list_clients(text, text, integer, integer, integer) from public, anon;
grant execute on function list_clients(text, text, integer, integer, integer) to authenticated;
