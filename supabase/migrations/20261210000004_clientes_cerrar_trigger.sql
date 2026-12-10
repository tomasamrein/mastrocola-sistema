-- La función del trigger de auditoría de clientes no debe poder llamarse desde la API.
revoke execute on function clients_audit() from public, anon, authenticated;
