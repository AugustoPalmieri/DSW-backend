import request from 'supertest';
import { app } from '../app.js';
import { getAdminToken, getClientToken, cleanupCliente } from '../test-helpers.js';

describe('Cliente API', () => {
  let clienteId: number;
  let otroClienteId: number;
  let clientToken: string;
  const adminToken = getAdminToken();
  const testEmail = `test${Date.now()}@test.com`;
  const otroEmail = `otro${Date.now()}@test.com`;

  afterAll(async () => {
    await cleanupCliente(clienteId, testEmail);
    await cleanupCliente(otroClienteId, otroEmail);
  });

  describe('POST /api/clientes', () => {
    it('debe rechazar contraseñas menores a 8 caracteres', async () => {
      const response = await request(app)
        .post('/api/clientes')
        .send({
          nombre: 'Juan',
          apellido: 'Pérez',
          telefono: '123456789',
          email: `corto${Date.now()}@test.com`,
          direccion: 'Calle Test 123',
          password: '12345'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('8 caracteres');
    });

    it('Cliente nuevo Juan Perez creado sin exponer passwordHash', async () => {
      const response = await request(app)
        .post('/api/clientes')
        .send({
          nombre: 'Juan',
          apellido: 'Pérez',
          telefono: '123456789',
          email: testEmail,
          direccion: 'Calle Test 123',
          password: 'password123'
        });

      expect(response.status).toBe(201);
      expect(response.body.message).toBe('Usuario registrado exitosamente');
      expect(response.body.data).toHaveProperty('idCliente');
      expect(response.body.data).not.toHaveProperty('passwordHash');
      clienteId = response.body.data.idCliente;

      const segundo = await request(app)
        .post('/api/clientes')
        .send({
          nombre: 'Maria',
          apellido: 'Gomez',
          telefono: '987654321',
          email: otroEmail,
          direccion: 'Av Siempre Viva 456',
          password: 'password123'
        });
      expect(segundo.status).toBe(201);
      otroClienteId = segundo.body.data.idCliente;
    });

    it('debería fallar si faltan campos obligatorios', async () => {
      const response = await request(app)
        .post('/api/clientes')
        .send({ nombre: 'Juan' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('Todos los campos son obligatorios');
    });
  });

  describe('POST /api/clientes/login', () => {
    it('debería hacer login correctamente', async () => {
      const response = await request(app)
        .post('/api/clientes/login')
        .send({ email: testEmail, password: 'password123' });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('token');
      expect(response.body.message).toBe('Inicio de sesión exitoso');
      clientToken = response.body.token;
    });

    it('debería fallar con credenciales incorrectas', async () => {
      const response = await request(app)
        .post('/api/clientes/login')
        .send({ email: testEmail, password: 'wrongpassword' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('Credenciales inválidas');
    });
  });

  describe('GET /api/clientes', () => {
    it('debería devolver todos los clientes sin passwordHash', async () => {
      const response = await request(app)
        .get('/api/clientes')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data).toBeInstanceOf(Array);
      for (const c of response.body.data) {
        expect(c).not.toHaveProperty('passwordHash');
      }
    });
  });

  describe('GET /api/clientes/:id', () => {
    it('debería devolver el cliente propio sin passwordHash', async () => {
      const token = clientToken || getClientToken(clienteId, testEmail);
      const response = await request(app)
        .get(`/api/clientes/${clienteId}`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('idCliente', clienteId);
      expect(response.body).not.toHaveProperty('passwordHash');
    });

    it('debería bloquear acceso IDOR a otro cliente con 403', async () => {
      const token = clientToken || getClientToken(clienteId, testEmail);
      const response = await request(app)
        .get(`/api/clientes/${otroClienteId}`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(403);
    });

    it('debería devolver 400 para ID no numérico', async () => {
      const response = await request(app)
        .get('/api/clientes/abc')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(400);
    });

    it('debería devolver 404 si no encuentra el cliente', async () => {
      const response = await request(app)
        .get('/api/clientes/999999')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(404);
      expect(response.body.message).toBe('Cliente Not Found');
    });
  });

  describe('PUT / PATCH /api/clientes/:id', () => {
    it('debería editar sin enviar password y no aceptar passwordHash inyectado', async () => {
      const response = await request(app)
        .put(`/api/clientes/${clienteId}`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({
          nombre: 'Juan Editado',
          apellido: 'Pérez',
          telefono: '3419999999',
          email: testEmail,
          direccion: 'Nueva Calle 789',
          passwordHash: 'hash_inyectado'
        });

      expect(response.status).toBe(200);
      expect(response.body.data.nombre).toBe('Juan Editado');
      expect(response.body.data).not.toHaveProperty('passwordHash');

      const loginCheck = await request(app)
        .post('/api/clientes/login')
        .send({ email: testEmail, password: 'password123' });
      expect(loginCheck.status).toBe(200);
    });

    it('debería hacer PATCH parcial sin sobrescribir otros campos con null', async () => {
      const response = await request(app)
        .patch(`/api/clientes/${clienteId}`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ telefono: '3411112222' });

      expect(response.status).toBe(200);
      expect(response.body.data.telefono).toBe('3411112222');
      expect(response.body.data.nombre).toBe('Juan Editado');
      expect(response.body.data.direccion).toBe('Nueva Calle 789');
    });

    it('debería rechazar edición IDOR de otro cliente con 403', async () => {
      const response = await request(app)
        .put(`/api/clientes/${otroClienteId}`)
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ nombre: 'Intruso' });

      expect(response.status).toBe(403);
    });
  });

  describe('DELETE /api/clientes/:id (borrado lógico)', () => {
    it('debe impedir el login después del borrado lógico', async () => {
      const delRes = await request(app)
        .delete(`/api/clientes/${otroClienteId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(delRes.status).toBe(200);

      const loginRes = await request(app)
        .post('/api/clientes/login')
        .send({ email: otroEmail, password: 'password123' });
      expect(loginRes.status).toBe(400);
    });
  });
});
