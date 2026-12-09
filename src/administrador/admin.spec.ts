import request from "supertest";
import jwt from "jsonwebtoken";
import { RowDataPacket } from "mysql2";
import { app } from "../app.js";
import { pool } from "../shared/db/conn.mysql.js";

describe("Admin OTP API", () => {
  const adminEmail = `admin.test.${Date.now()}@test.com`;

  beforeAll(async () => {
    await pool.execute(
      "INSERT INTO administradores (email) VALUES (?)",
      [adminEmail]
    );
  });

  afterAll(async () => {
    await pool.execute("DELETE FROM administradores WHERE email = ?", [adminEmail]);
  });

  it("debe enviar código y registrar expiración en base de datos", async () => {
    const res = await request(app)
      .post("/api/admin/enviar-codigo")
      .send({ email: adminEmail });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT codigo, codigoExpira, intentosFallidos FROM administradores WHERE email = ?",
      [adminEmail]
    );
    expect(rows.length).toBe(1);
    expect(rows[0].codigo).toMatch(/^\d{6}$/);
    expect(rows[0].codigoExpira).not.toBeNull();
    expect(Number(rows[0].intentosFallidos)).toBe(0);
  });

  it("debe rechazar un código expirado", async () => {
    await pool.execute(
      "UPDATE administradores SET codigo = '123456', codigoExpira = DATE_SUB(NOW(), INTERVAL 5 MINUTE), intentosFallidos = 0 WHERE email = ?",
      [adminEmail]
    );

    const res = await request(app)
      .post("/api/admin/verificar-codigo")
      .send({ email: adminEmail, codigo: "123456" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("debe bloquear tras 5 intentos fallidos", async () => {
    await pool.execute(
      "UPDATE administradores SET codigo = '987654', codigoExpira = DATE_ADD(NOW(), INTERVAL 10 MINUTE), intentosFallidos = 0 WHERE email = ?",
      [adminEmail]
    );

    for (let i = 0; i < 4; i++) {
      const failRes = await request(app)
        .post("/api/admin/verificar-codigo")
        .send({ email: adminEmail, codigo: "111111" });
      expect(failRes.status).toBe(400);
    }

    const lockedRes = await request(app)
      .post("/api/admin/verificar-codigo")
      .send({ email: adminEmail, codigo: "111111" });
    expect(lockedRes.status).toBe(429);
  });

  it("debe emitir JWT de admin con código válido e impedir reutilización", async () => {
    await pool.execute(
      "UPDATE administradores SET codigo = '445566', codigoExpira = DATE_ADD(NOW(), INTERVAL 10 MINUTE), intentosFallidos = 0 WHERE email = ?",
      [adminEmail]
    );

    const okRes = await request(app)
      .post("/api/admin/verificar-codigo")
      .send({ email: adminEmail, codigo: "445566" });

    expect(okRes.status).toBe(200);
    expect(okRes.body.success).toBe(true);
    expect(typeof okRes.body.token).toBe("string");

    const decoded: any = jwt.verify(okRes.body.token, process.env.JWT_SECRET!);
    expect(decoded.rol).toBe("admin");
    expect(decoded.email).toBe(adminEmail);

    const reuseRes = await request(app)
      .post("/api/admin/verificar-codigo")
      .send({ email: adminEmail, codigo: "445566" });
    expect(reuseRes.status).toBe(400);
  });
});
