-- Seguridad: cerrar el registro de usuarios a nivel base de datos.
-- Las políticas RLS dejan pasar a cualquier usuario "authenticated"; si alguien se registra
-- (registro público de Auth abierto, o adivinando la URL de la API), tendría acceso total.
-- Este trigger solo deja crear usuarios cuyo correo esté en allowed_emails, sin importar la
-- configuración del panel. Para dar de alta a alguien nuevo: insertar su correo en allowed_emails
-- y recién después crearlo en Auth.

create table if not exists allowed_emails (
  email text primary key check (email = lower(email))
);
alter table allowed_emails enable row level security;
revoke all on allowed_emails from public, anon, authenticated;

insert into allowed_emails (email)
select lower(email) from auth.users where email is not null
on conflict do nothing;

create or replace function guard_user_signup()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.email is null or not exists (select 1 from allowed_emails where email = lower(new.email)) then
    raise exception 'Registro cerrado' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke execute on function guard_user_signup() from public, anon, authenticated;
grant execute on function guard_user_signup() to supabase_auth_admin;

drop trigger if exists guard_user_signup on auth.users;
create trigger guard_user_signup before insert on auth.users
  for each row execute function guard_user_signup();

-- rls_auto_enable es un event trigger interno: no debe poder llamarse desde la API.
revoke execute on function rls_auto_enable() from public, anon, authenticated;

-- Nada nuevo queda expuesto a anon por defecto.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon, public;
