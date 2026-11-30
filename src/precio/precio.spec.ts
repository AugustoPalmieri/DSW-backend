import request from 'supertest';
import { app } from '../app.js';
import { getAdminToken, cleanupHamburguesa } from '../test-helpers.js';

describe('Precio API', () => {
  const adminToken = getAdminToken();
  let hamburguesaId: number;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/hamburguesas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nombre: `Burger Precio ${Date.now()}`,
        descripcion: 'Prueba de precio vigente',
        precio: 9850.5
      });
    hamburguesaId = res.body.data.idHamburguesa;
  });

  afterAll(async () => {
    await cleanupHamburguesa(hamburguesaId);
  });

  it('debe devolver el precio vigente como número', async () => {
    const res = await request(app).get(`/api/precios/actual/${hamburguesaId}`);
    expect(res.status).toBe(200);
    expect(typeof res.body).toBe('number');
    expect(res.body).toBe(9850.5);
  });

  it('debe devolver 400 para un ID no numérico', async () => {
    const res = await request(app).get('/api/precios/actual/abc');
    expect(res.status).toBe(400);
  });

  it('debe devolver 404 si no existe precio para la hamburguesa', async () => {
    const res = await request(app).get('/api/precios/actual/999999');
    expect(res.status).toBe(404);
  });
});
