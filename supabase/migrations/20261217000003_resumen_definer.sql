-- create_statement escribe en statements e idempotency_keys, que el usuario solo puede leer: como el resto de las RPC
-- de documentos (create_return, create_sale…), corre como definer y valida la sesión con auth.uid().
alter function create_statement(uuid, uuid) security definer;
