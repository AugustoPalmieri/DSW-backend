import request from "supertest";
import crypto from "crypto";
import { app } from "../app.js";
import { pool } from "../shared/db/conn.mysql.js";
import transporter from "../mailService.js";
import { cleanupCliente } from "../test-helpers.js";

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

describe("Password Reset API", () => {
  const testEmail = `reset.test.${Date.now()}@test.com`;
  let clienteId: number;

  beforeAll(async () => {
    const res = await request(app)
      .post("/api/clientes")
      .send({
        nombre: "Test",
        apellido: "Reset",
        telefono: "3415550000",
        email: testEmail,
        direccion: "Calle Falsa 123",
        password: "passwordInicial1"
      });
    clienteId = res.body.data.idCliente;
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM password_reset_codes WHERE email = ?", [testEmail]);
    (transporter.sendMail as jest.Mock).mockClear();
  });

  afterAll(async () => {
    await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [testEmail]);
    await cleanupCliente(clienteId, testEmail);
  });

  it("debe devolver respuesta neutra para emails no registrados sin enviar correo", async () => {
    const res = await request(app)
      .post("/api/clientes/reset-password/send-code")
      .send({ email: "noexiste@ejemplo.com" });

    expect(res.status).toBe(200);
    expect(res.body.message).toContain("Si el email está registrado");
    expect(transporter.sendMail).not.toHaveBeenCalled();
  });

  it("debe aplicar cooldown de 60 segundos entre solicitudes al mismo email", async () => {
    const firstRes = await request(app)
      .post("/api/clientes/reset-password/send-code")
      .send({ email: testEmail });
    expect(firstRes.status).toBe(200);
    expect(transporter.sendMail).toHaveBeenCalledTimes(1);

    const secondRes = await request(app)
      .post("/api/clientes/reset-password/send-code")
      .send({ email: testEmail });
    expect(secondRes.status).toBe(429);
    expect(transporter.sendMail).toHaveBeenCalledTimes(1);
  });

  it("debe rechazar el reseteo sin haber verificado el código previamente", async () => {
    const sendRes = await request(app)
      .post("/api/clientes/reset-password/send-code")
      .send({ email: testEmail });
    expect(sendRes.status).toBe(200);

    const bypassRes = await request(app)
      .post("/api/clientes/reset-password/reset")
      .send({ email: testEmail, newPassword: "nuevaPassword123" });
    expect(bypassRes.status).toBe(400);
  });

  it("debe rechazar contraseñas menores a 8 caracteres", async () => {
    const res = await request(app)
      .post("/api/clientes/reset-password/reset")
      .send({ email: testEmail, resetToken: "cualquiera", newPassword: "corta" });
    expect(res.status).toBe(400);
  });

  it("debe bloquear tras 5 intentos fallidos de verificación", async () => {
    await request(app)
      .post("/api/clientes/reset-password/send-code")
      .send({ email: testEmail });

    for (let i = 0; i < 4; i++) {
      const failRes = await request(app)
        .post("/api/clientes/reset-password/verify-code")
        .send({ email: testEmail, code: "000000" });
      expect(failRes.status).toBe(400);
    }

    const lockedRes = await request(app)
      .post("/api/clientes/reset-password/verify-code")
      .send({ email: testEmail, code: "000000" });
    expect(lockedRes.status).toBe(429);
  });

  it("debe permitir el flujo completo con código válido y evitar reutilización del token", async () => {
    const knownCode = "654321";
    await pool.execute(
      `INSERT INTO password_reset_codes (email, codeHash, resetTokenHash, expiresAt, attempts, verified)
       VALUES (?, ?, NULL, DATE_ADD(NOW(), INTERVAL 10 MINUTE), 0, 0)
       ON DUPLICATE KEY UPDATE
         codeHash = VALUES(codeHash),
         resetTokenHash = NULL,
         expiresAt = VALUES(expiresAt),
         attempts = 0,
         verified = 0`,
      [testEmail, sha256Hex(knownCode)]
    );

    const verifyRes = await request(app)
      .post("/api/clientes/reset-password/verify-code")
      .send({ email: testEmail, code: knownCode });
    expect(verifyRes.status).toBe(200);
    expect(typeof verifyRes.body.resetToken).toBe("string");

    const resetToken = verifyRes.body.resetToken;

    const resetRes = await request(app)
      .post("/api/clientes/reset-password/reset")
      .send({ email: testEmail, resetToken, newPassword: "nuevaPassword2026" });
    expect(resetRes.status).toBe(200);

    const reuseRes = await request(app)
      .post("/api/clientes/reset-password/reset")
      .send({ email: testEmail, resetToken, newPassword: "otraPassword2026" });
    expect(reuseRes.status).toBe(400);

    const loginRes = await request(app)
      .post("/api/clientes/login")
      .send({ email: testEmail, password: "nuevaPassword2026" });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body).toHaveProperty("token");
  });
});
