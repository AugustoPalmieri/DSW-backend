# 🍔 Sistema de Gestión Integral de Hamburguesería

## **Universidad Tecnológica Nacional - FRRo**
### **Desarrollo de Software**

## Participantes

| Nombre | Legajo |
|--------|--------|
| Diaz, Iñaki Enrique | 48944 |
| Palmieri, Augusto | 51705 |

<img src="./uploads/u14.png" alt="Imagen presentación" width="600"/>

---

# DSW-backend - API Hamburguesería

API REST para el sistema de gestión integral de hamburguesería desarrollada con Node.js, Express y TypeScript (ESM).

## Tecnologías

- Node.js + Express 4
- TypeScript (ESM)
- MySQL 8 (`mysql2`)
- Autenticación JWT (`jsonwebtoken`) + hash con `bcryptjs`
- Subida de imágenes con `multer`
- Envío de correos con `nodemailer`
- Tests de integración con `jest` y `supertest`

## Requisitos previos

- Node.js 18+
- MySQL 8.0+
- npm

## Instalación y puesta en marcha

1. Instalar dependencias:

```bash
npm install
```

2. Crear bases de datos y usuario local en MySQL ejecutando `db/bootstrap.sql` (con usuario `root` o con privilegios administrativos):

```bash
mysql -u root -p < db/bootstrap.sql
```

3. Crear el archivo `.env` a partir de `.env.example` y completar las variables necesarias (`JWT_SECRET`, `EMAIL_USER`, `EMAIL_PASSWORD`, `ADMIN_EMAIL`, etc.):

```bash
cp .env.example .env
```

4. Ejecutar migraciones (desarrollo y testing) y datos iniciales de desarrollo:

```bash
npm run db:migrate
npm run db:migrate:test
npm run db:seed
```

5. Levantar el servidor en desarrollo (`http://localhost:3000`):

```bash
npm run start:dev
```

## Scripts disponibles

- `npm run start:dev`: compila en modo watch y reinicia el servidor.
- `npm run build`: compila TypeScript en `dist/`.
- `npm start`: ejecuta el servidor compilado (`dist/server.js`).
- `npm run db:migrate`: aplica migraciones pendientes en `DB_NAME`.
- `npm run db:migrate:test`: aplica migraciones pendientes en `DB_NAME_TEST`.
- `npm run db:seed`: inserta datos iniciales de desarrollo.
- `npm test`: ejecuta la suite de tests contra `DB_NAME_TEST`.

## Endpoints principales

- **Clientes y autenticación:** `/api/clientes` (`POST /`, `POST /login`, `GET /`, `GET /:id`, `PUT /:id`, `DELETE /:id`, `/request-password-reset`, `/verify-reset-code`, `/reset-password`)
- **Administrador (OTP):** `/api/admin` (`POST /enviar-codigo`, `POST /verificar-codigo`)
- **Hamburguesas:** `/api/hamburguesas` (`GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`)
- **Precios:** `/api/precios` (`GET /`, `GET /:idHamburguesa`, `POST /`, `PUT /:idHamburguesa/:fechaDesde`)
- **Ingredientes:** `/api/ingredientes` (`GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`)
- **Pedidos:** `/api/pedidos` (`GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PUT /:id/estado`, `DELETE /:id`)
- **Delivery:** `/api/delivery` (`GET /`, `PUT /`)
- **Contacto:** `/api/contacto` (`POST /`)
