import request from 'supertest';
import { app } from '../app.js';
import { getAdminToken, cleanupIngredientes } from '../test-helpers.js';

describe('Ingredientes API', () => {
  const adminToken = getAdminToken();
  const createdIds: number[] = [];

  afterAll(async () => {
    await cleanupIngredientes(createdIds);
  });

  describe('GET /api/ingredientes', () => {
    it('debería devolver todos los ingredientes', async () => {
      const response = await request(app).get('/api/ingredientes');
      expect(response.status).toBe(200);
      expect(response.body.data).toBeInstanceOf(Array);
    });
  });

  describe('GET /api/ingredientes/:codIngrediente', () => {
    it('debería devolver un ingrediente por su código', async () => {
      const createResponse = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: `Ingrediente Test Get ${Date.now()}`, stock: 50 });

      const codIngrediente = createResponse.body.data.codIngrediente;
      if (codIngrediente) createdIds.push(codIngrediente);

      const response = await request(app).get(`/api/ingredientes/${codIngrediente}`);
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('codIngrediente', codIngrediente);
      expect(response.body.stock).toBe(50);
    });

    it('debería devolver 400 si el código no es numérico', async () => {
      const response = await request(app).get('/api/ingredientes/abc');
      expect(response.status).toBe(400);
    });

    it('debería devolver 404 si no se encuentra el ingrediente', async () => {
      const response = await request(app).get('/api/ingredientes/999999');
      expect(response.status).toBe(404);
      expect(response.body.message).toBe('ingrediente Not Found');
    });
  });

  describe('POST /api/ingredientes', () => {
    it('debería crear un nuevo ingrediente y rechazar duplicado', async () => {
      const nombre = `Lechuga Test ${Date.now()}`;
      const response = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: nombre, stock: 100 });

      expect(response.status).toBe(201);
      expect(response.body.message).toBe('INGREDIENTE CREADA');
      expect(response.body.data).toHaveProperty('codIngrediente');
      if (response.body.data?.codIngrediente) {
        createdIds.push(response.body.data.codIngrediente);
      }

      const dupResponse = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: nombre.toLowerCase(), stock: 10 });
      expect(dupResponse.status).toBe(400);
    });

    it('debería rechazar descripción vacía o stock negativo/decimal', async () => {
      const sinDesc = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stock: 10 });
      expect(sinDesc.status).toBe(400);

      const stockNeg = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: `Neg ${Date.now()}`, stock: -5 });
      expect(stockNeg.status).toBe(400);

      const stockDec = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: `Dec ${Date.now()}`, stock: 2.5 });
      expect(stockDec.status).toBe(400);
    });
  });

  describe('PUT / PATCH /api/ingredientes/:codIngrediente', () => {
    it('debería actualizar un ingrediente y soportar PATCH parcial sin poner null', async () => {
      const createResponse = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: `Ingrediente Test Update ${Date.now()}`, stock: 30 });

      const codIngrediente = createResponse.body.data.codIngrediente;
      if (codIngrediente) createdIds.push(codIngrediente);

      const nombreActualizado = `Tomate Actualizado ${Date.now()}`;
      const putRes = await request(app)
        .put(`/api/ingredientes/${codIngrediente}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: nombreActualizado, stock: 120 });

      expect(putRes.status).toBe(200);
      expect(putRes.body.message).toBe('INGREDIENTE MODIFICADO CORRECTAMENTE');
      expect(putRes.body.data).toHaveProperty('descripcion', nombreActualizado);

      const patchRes = await request(app)
        .patch(`/api/ingredientes/${codIngrediente}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stock: 80 });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.stock).toBe(80);
      expect(patchRes.body.data.descripcion).toBe(nombreActualizado);
    });

    it('debería devolver 404 si no se encuentra el ingrediente', async () => {
      const response = await request(app)
        .put('/api/ingredientes/999999')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: 'Tomate', stock: 120 });

      expect(response.status).toBe(404);
      expect(response.body.message).toBe('ingrediente Not Found');
    });
  });

  describe('DELETE /api/ingredientes/:codIngrediente', () => {
    it('debería hacer borrado lógico e impedir leer o editar luego', async () => {
      const createResponse = await request(app)
        .post('/api/ingredientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ descripcion: `Ingrediente Test Delete ${Date.now()}`, stock: 25 });

      const codIngrediente = createResponse.body.data.codIngrediente;
      if (codIngrediente) createdIds.push(codIngrediente);

      const delRes = await request(app)
        .delete(`/api/ingredientes/${codIngrediente}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.message).toBe('INGREDIENTE ELIMINADO CORRECTAMENTE');

      const getAfter = await request(app).get(`/api/ingredientes/${codIngrediente}`);
      expect(getAfter.status).toBe(404);

      const putAfter = await request(app)
        .put(`/api/ingredientes/${codIngrediente}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stock: 99 });
      expect(putAfter.status).toBe(404);
    }, 10000);
  });
});
