import request from 'supertest';
import { app } from '../app.js';
import { pool } from '../shared/db/conn.mysql.js';
import {
  getAdminToken,
  getClientToken,
  cleanupPedido,
  cleanupHamburguesa,
  cleanupCliente,
  cleanupIngredientes
} from '../test-helpers.js';

describe('Pedido API', () => {
  const adminToken = getAdminToken();
  const createdPedidos: number[] = [];
  const createdHamburguesas: number[] = [];
  const createdIngredientes: number[] = [];
  let clienteId: number;
  let otroClienteId: number;
  let clientToken: string;
  let otroClientToken: string;
  let burgerAId: number;
  let burgerBId: number;
  let carneCod: number;
  let deliveryId: number | undefined;

  beforeAll(async () => {
    const testEmail = `testpedido${Date.now()}@test.com`;
    const otroEmail = `otropedido${Date.now()}@test.com`;

    const c1 = await request(app).post('/api/clientes').send({
      nombre: 'Test',
      apellido: 'Cliente',
      telefono: '123456789',
      email: testEmail,
      direccion: 'Test 123',
      password: 'password123'
    });
    clienteId = c1.body.data.idCliente;
    clientToken = getClientToken(clienteId, testEmail);

    const c2 = await request(app).post('/api/clientes').send({
      nombre: 'Otro',
      apellido: 'Cliente',
      telefono: '987654321',
      email: otroEmail,
      direccion: 'Otra 456',
      password: 'password123'
    });
    otroClienteId = c2.body.data.idCliente;
    otroClientToken = getClientToken(otroClienteId, otroEmail);

    const ingRes = await request(app)
      .post('/api/ingredientes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ descripcion: `Carne Pedido Test ${Date.now()}`, stock: 5 });
    carneCod = ingRes.body.data.codIngrediente;
    createdIngredientes.push(carneCod);

    const delRes = await request(app)
      .post('/api/delivery')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ precio: 1500 });
    deliveryId = delRes.body.data?.idDelivery;

    const hA = await request(app)
      .post('/api/hamburguesas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nombre: 'Burger A, Con Coma',
        descripcion: 'Usa 2 carnes',
        precio: 10000,
        ingredientes: [{ codIngrediente: carneCod, cantidad: 2 }]
      });
    burgerAId = hA.body.data.idHamburguesa;
    createdHamburguesas.push(burgerAId);

    const hB = await request(app)
      .post('/api/hamburguesas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nombre: 'Burger B',
        descripcion: 'Usa 2 carnes',
        precio: 8000,
        ingredientes: [{ codIngrediente: carneCod, cantidad: 2 }]
      });
    burgerBId = hB.body.data.idHamburguesa;
    createdHamburguesas.push(burgerBId);
  });

  afterAll(async () => {
    for (const id of createdPedidos) {
      await cleanupPedido(id);
    }
    for (const id of createdHamburguesas) {
      await cleanupHamburguesa(id);
    }
    await cleanupIngredientes(createdIngredientes);
    if (deliveryId) {
      await pool.query('DELETE FROM delivery WHERE idDelivery = ?', [deliveryId]);
    }
    await cleanupCliente(clienteId);
    await cleanupCliente(otroClienteId);
  });

  describe('POST /api/pedidos (seguridad, stock acumulado y total histórico)', () => {
    it('debe rechazar creación sin autenticación con 401', async () => {
      const res = await request(app).post('/api/pedidos').send({
        modalidad: 'TAKEAWAY',
        idCliente: clienteId,
        hamburguesas: [{ idHamburguesa: burgerAId, cantidad: 1 }]
      });
      expect(res.status).toBe(401);
    });

    it('debe rechazar stock acumulado insuficiente entre dos hamburguesas sin crear pedido huérfano', async () => {
      // Stock inicial = 5; 2x BurgerA (4) + 1x BurgerB (2) = 6 > 5
      const res = await request(app)
        .post('/api/pedidos')
        .set('Authorization', `Bearer ${clientToken}`)
        .send({
          modalidad: 'TAKEAWAY',
          hamburguesas: [
            { idHamburguesa: burgerAId, cantidad: 2 },
            { idHamburguesa: burgerBId, cantidad: 1 }
          ]
        });

      expect(res.status).toBe(400);
      expect(res.body.message.toLowerCase()).toContain('stock insuficiente');

      const ingAfter = await request(app).get(`/api/ingredientes/${carneCod}`);
      expect(ingAfter.body.stock).toBe(5);
    });

    it('debe crear pedido con estado forzado en servidor, delivery incluido y monto histórico inmutable', async () => {
      const res = await request(app)
        .post('/api/pedidos')
        .set('Authorization', `Bearer ${clientToken}`)
        .send({
          modalidad: 'DELIVERY',
          estado: 'ENTREGADO',
          idCliente: otroClienteId,
          hamburguesas: [{ idHamburguesa: burgerAId, cantidad: 1 }]
        });

      expect(res.status).toBe(201);
      expect(res.body.message).toBe('PEDIDO CREADO');
      expect(res.body.data.estado).toBe('EN PROCESO');
      expect(res.body.data.idCliente).toBe(clienteId);
      expect(res.body.data.montoTotal).toBe(11500);
      const pedidoId = res.body.data.idPedido;
      createdPedidos.push(pedidoId);

      // Stock bajó de 5 a 3
      const ingAfter = await request(app).get(`/api/ingredientes/${carneCod}`);
      expect(ingAfter.body.stock).toBe(3);

      // Cambiar precio de BurgerA no debe alterar el montoTotal histórico del pedido
      await request(app)
        .put(`/api/hamburguesas/${burgerAId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ precio: 20000 });

      const getRes = await request(app)
        .get(`/api/pedidos/${pedidoId}`)
        .set('Authorization', `Bearer ${clientToken}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.montoTotal).toBe(11500);
      expect(getRes.body.hamburguesas[0].nombre).toBe('Burger A, Con Coma');
      expect(getRes.body.hamburguesas[0].precioUnitario).toBe(10000);

      // Restaurar precio a 10000
      await request(app)
        .put(`/api/hamburguesas/${burgerAId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ precio: 10000 });
    });

    it('debería fallar si no incluye hamburguesas', async () => {
      const response = await request(app)
        .post('/api/pedidos')
        .set('Authorization', `Bearer ${clientToken}`)
        .send({ modalidad: 'TAKEAWAY', hamburguesas: [] });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe('Debe incluir al menos una hamburguesa en el pedido');
    });
  });

  describe('GET / PUT /api/pedidos/:id (IDOR, delivery, delta de stock y estado)', () => {
    it('debe bloquear acceso IDOR de otro cliente con 403', async () => {
      const pedidoId = createdPedidos[0];
      const getOther = await request(app)
        .get(`/api/pedidos/${pedidoId}`)
        .set('Authorization', `Bearer ${otroClientToken}`);
      expect(getOther.status).toBe(403);

      const putOther = await request(app)
        .put(`/api/pedidos/${pedidoId}`)
        .set('Authorization', `Bearer ${otroClientToken}`)
        .send({
          modalidad: 'TAKEAWAY',
          hamburguesas: [{ idHamburguesa: burgerBId, cantidad: 1 }]
        });
      expect(putOther.status).toBe(403);
    });

    it('debe actualizar pedido con delivery y ajustar delta de stock', async () => {
      const pedidoId = createdPedidos[0];
      // Antes: 1x BurgerA (2 carnes), stock actual = 3. Ahora: 2x BurgerB (4 carnes) => delta +2 => stock queda en 1
      const putRes = await request(app)
        .put(`/api/pedidos/${pedidoId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          modalidad: 'DELIVERY',
          hamburguesas: [{ idHamburguesa: burgerBId, cantidad: 2 }]
        });

      expect(putRes.status).toBe(200);
      expect(putRes.body.data.montoTotal).toBe(17500);

      const ingAfter = await request(app).get(`/api/ingredientes/${carneCod}`);
      expect(ingAfter.body.stock).toBe(1);
    });

    it('debe rechazar estado inválido y bloquear edición tras pasar a ENTREGADO', async () => {
      const pedidoId = createdPedidos[0];

      const badEstado = await request(app)
        .put(`/api/pedidos/${pedidoId}/estado`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ estado: 'CUALQUIER_COSA' });
      expect(badEstado.status).toBe(400);

      const delivered = await request(app)
        .put(`/api/pedidos/${pedidoId}/estado`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ estado: 'ENTREGADO' });
      expect(delivered.status).toBe(200);

      const editDelivered = await request(app)
        .put(`/api/pedidos/${pedidoId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          modalidad: 'TAKEAWAY',
          hamburguesas: [{ idHamburguesa: burgerBId, cantidad: 1 }]
        });
      expect(editDelivered.status).toBe(400);
    });

    it('debería devolver 404 si no encuentra el pedido', async () => {
      const response = await request(app)
        .get('/api/pedidos/999999')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(response.status).toBe(404);
      expect(response.body.message).toBe('Pedido No Encontrado');
    });
  });
});
