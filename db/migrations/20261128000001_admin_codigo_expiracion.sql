ALTER TABLE administradores
  ADD COLUMN codigoExpira DATETIME NULL,
  ADD COLUMN intentosFallidos INT NOT NULL DEFAULT 0;
