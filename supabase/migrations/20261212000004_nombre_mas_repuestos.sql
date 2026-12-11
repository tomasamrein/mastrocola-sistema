-- El negocio pasa a llamarse "MAS Repuestos" (encabezado de remitos, presupuestos y devoluciones).
alter table business alter column name set default 'MAS Repuestos';
update business set name = 'MAS Repuestos' where name = 'Mastrocola Repuestos';
