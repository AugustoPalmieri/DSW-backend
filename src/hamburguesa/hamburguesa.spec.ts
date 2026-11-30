import request from 'supertest';
import { app } from '../app.js';
import { getAdminToken, cleanupHamburguesa } from '../test-helpers.js';

describe('Hamburguesa API', () => {
  let hamburguesaId: number;
  const adminToken = getAdminToken();

  afterAll(async () => {
    await cleanupHamburguesa(hamburguesaId);
  });

  describe('GET /api/hamburguesas', () => {
    it('debería devolver todas las hamburguesas', async () => {
      const response = await request(app).get('/api/hamburguesas');
      expect(response.status).toBe(200);
      expect(response.body.data).toBeInstanceOf(Array);
    });
  });

  describe('POST /api/hamburguesas', () => {
    it('debería rechazar JSON de ingredientes malformado', async () => {
      const response = await request(app)
        .post('/api/hamburguesas')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('nombre', 'Burger Mala')
        .field('descripcion', 'Desc')
        .field('precio', '1000')
        .field('ingredientes', '{malformed');

      expect(response.status).toBe(400);
    });

    it('debería rechazar archivos que no sean imágenes válidas', async () => {
      const response = await request(app)
        .post('/api/hamburguesas')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('nombre', 'Burger XSS')
        .field('descripcion', 'Desc')
        .field('precio', '1000')
        .attach('imagen', Buffer.from('<script>alert(1)</script>'), {
          filename: 'malicioso.html',
          contentType: 'text/html'
        });

      expect(response.status).toBe(400);
    });

    it('debería crear una nueva hamburguesa con precio numérico', async () => {
      const response = await request(app)
        .post('/api/hamburguesas')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: 'Hamburguesa Test',
          descripcion: 'Una hamburguesa de prueba',
          precio: 15.99
        });

      expect(response.status).toBe(201);
      expect(response.body.message).toBe('HAMBURGUESA CREADA');
      expect(response.body.data).toHaveProperty('idHamburguesa');
      expect(response.body.data.precio).toBe(15.99);
      hamburguesaId = response.body.data.idHamburguesa;
    });
  });

  describe('GET /api/hamburguesas/:id', () => {
    it('debería devolver una hamburguesa por ID con precio numérico', async () => {
      const response = await request(app).get(`/api/hamburguesas/${hamburguesaId}`);
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('idHamburguesa', hamburguesaId);
      expect(response.body.precio).toBe(15.99);
    });

    it('debería devolver 400 para ID no numérico', async () => {
      const response = await request(app).get('/api/hamburguesas/abc');
      expect(response.status).toBe(400);
    });

    it('debería devolver 404 si no encuentra la hamburguesa', async () => {
      const response = await request(app).get('/api/hamburguesas/999999');
      expect(response.status).toBe(404);
      expect(response.body.message).toBe('Hamburguesa Not Found');
    });
  });

  describe('PUT /api/hamburguesas/:id', () => {
    it('debería actualizar una hamburguesa existente sin perder campos omitidos', async () => {
      const response = await request(app)
        .put(`/api/hamburguesas/${hamburguesaId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: 'Hamburguesa Test Actualizada',
          precio: 18.99
        });

      expect(response.status).toBe(200);
      expect(response.body.message).toBe('HAMBURGUESA MODIFICADA CORRECTAMENTE');
      expect(response.body.data.nombre).toBe('Hamburguesa Test Actualizada');
      expect(response.body.data.descripcion).toBe('Una hamburguesa de prueba');
      expect(response.body.data.precio).toBe(18.99);
    });

    it('debería devolver 404 si no encuentra la hamburguesa', async () => {
      const response = await request(app)
        .put('/api/hamburguesas/999999')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ nombre: 'Test' });

      expect(response.status).toBe(404);
      expect(response.body.message).toBe('Hamburguesa Not Found');
    });
  });

  describe('DELETE /api/hamburguesas/:id', () => {
    it('debería eliminar lógicamente e impedir leer o editar luego', async () => {
      const response = await request(app)
        .delete(`/api/hamburguesas/${hamburguesaId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(response.status).toBe(200);
      expect(response.body.message).toBe('HAMBURGUESA ELIMINADA CORRECTAMENTE');

      const getAfter = await request(app).get(`/api/hamburguesas/${hamburguesaId}`);
      expect(getAfter.status).toBe(404);

      const putAfter = await request(app)
        .put(`/api/hamburguesas/${hamburguesaId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ nombre: 'No debería' });
      expect(putAfter.status).toBe(404);
    });
  });
});
