-- Test del registro cerrado (guard_user_signup). Se corre con el conector; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_ok boolean := false;
begin
  -- Un correo que no está en allowed_emails no puede crearse.
  begin
    insert into auth.users (id, email) values (gen_random_uuid(), 'intruso-zqx@example.com');
  exception when others then
    v_ok := sqlerrm like '%Registro cerrado%';
  end;
  assert v_ok, 'el correo no permitido debe rechazarse con "Registro cerrado"';

  -- Un correo permitido (sin importar mayúsculas) sí pasa el guard.
  insert into allowed_emails (email) values ('permitido-zqx@example.com');
  insert into auth.users (id, email) values (gen_random_uuid(), 'Permitido-ZQX@example.com');
  assert exists (select 1 from auth.users where lower(email) = 'permitido-zqx@example.com'), 'el correo permitido se crea';

  -- allowed_emails no es accesible desde la API.
  assert not has_table_privilege('authenticated', 'allowed_emails', 'select'), 'authenticated no lee allowed_emails';
  assert not has_table_privilege('anon', 'allowed_emails', 'select'), 'anon no lee allowed_emails';

  raise exception 'TESTS_OK seguridad';
end $$;
