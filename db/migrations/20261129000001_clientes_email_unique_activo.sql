ALTER TABLE clientes
  ADD COLUMN email_activo VARCHAR(60) GENERATED ALWAYS AS (IF(activo = 1, LOWER(email), NULL)) VIRTUAL,
  ADD UNIQUE KEY uq_clientes_email_activo (email_activo);
