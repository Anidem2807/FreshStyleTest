-- A quién se le pide anticipo: Snoop puede marcar a un cliente para pedirle siempre o nunca.
-- Sin marca (null) se siguen las reglas del ajuste 'anticipo': clientes nuevos y clientes con faltas.
alter table public.clientes add column anticipo text check (anticipo in ('siempre', 'nunca'));

-- Reglas por defecto: solo a clientes nuevos y a quien junte 2 faltas (plantones o cancelaciones).
update public.ajustes
set valor = valor || '{"para": "reglas", "nuevos": true, "faltas": 2}'::jsonb
where clave = 'anticipo' and not (valor ? 'para');
