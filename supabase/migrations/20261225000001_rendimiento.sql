-- Rendimiento (recomendaciones del asesor de Supabase): índices de claves foráneas y RLS que evalúa auth.uid() una sola vez.
create index if not exists quote_items_product_idx on quote_items (product_id);
create index if not exists return_items_product_idx on return_items (product_id);
create index if not exists shelves_aisle_idx on shelves (aisle);

alter policy own_select on dashboard_layouts using (user_id = (select auth.uid()));
alter policy own_insert on dashboard_layouts with check (user_id = (select auth.uid()));
alter policy own_update on dashboard_layouts using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy own_delete on dashboard_layouts using (user_id = (select auth.uid()));
