import request from "supertest";
import { app } from "../app.js";
import { pool } from "../shared/db/conn.mysql.js";
import { getAdminToken, getClientToken } from "../test-helpers.js";

describe("Delivery API", () => {
  const adminToken = getAdminToken();
  const clientToken = getClientToken(1, "cliente@ejemplo.com");
  const insertedIds: number[] = [];

  afterAll(async () => {
    if (insertedIds.length > 0) {
      await pool.query("DELETE FROM delivery WHERE idDelivery IN (?)", [insertedIds]);
    }
  });

  it("debe rechazar creación sin token de administrador", async () => {
    const noAuth = await request(app).post("/api/delivery").send({ precio: 1000 });
    expect(noAuth.status).toBe(401);

    const asClient = await request(app)
      .post("/api/delivery")
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ precio: 1000 });
    expect(asClient.status).toBe(403);
  });

  it("debe rechazar precio faltante o negativo", async () => {
    const missing = await request(app)
      .post("/api/delivery")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(missing.status).toBe(400);

    const negative = await request(app)
      .post("/api/delivery")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ precio: -100 });
    expect(negative.status).toBe(400);
  });

  it("debe permitir configurar delivery gratis ($0) y devolver precio numérico", async () => {
    const createZero = await request(app)
      .post("/api/delivery")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ precio: 0 });

    expect(createZero.status).toBe(201);
    expect(createZero.body.data.precio).toBe(0);
    if (createZero.body.data?.idDelivery) insertedIds.push(createZero.body.data.idDelivery);

    const latest = await request(app).get("/api/delivery");
    expect(latest.status).toBe(200);
    expect(typeof latest.body.data.precio).toBe("number");
    expect(latest.body.data.precio).toBe(0);
  });

  it("debe actualizar y devolver el nuevo valor vigente", async () => {
    const createVal = await request(app)
      .post("/api/delivery")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ precio: 2500 });

    expect(createVal.status).toBe(201);
    if (createVal.body.data?.idDelivery) insertedIds.push(createVal.body.data.idDelivery);

    const latest = await request(app).get("/api/delivery");
    expect(latest.status).toBe(200);
    expect(latest.body.data.precio).toBe(2500);
  });
});
