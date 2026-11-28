import { Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { RowDataPacket } from "mysql2";
import { pool } from "../shared/db/conn.mysql.js";
import transporter from "../mailService.js";

const OTP_TTL_MINUTES = 10;
const OTP_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const MIN_PASSWORD_LENGTH = 8;
const GENERIC_SEND_MESSAGE = "Si el email está registrado, se enviará un código de recuperación";

function sha256Hex(value: string): string {
    return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function safeHexEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

async function sendCode(req: Request, res: Response) {
    const email = String(req.body?.email || "").trim().toLowerCase();

    if (!email) {
        return res.status(400).json({ error: "Email es requerido" });
    }

    try {
        const [clientes] = await pool.query<RowDataPacket[]>(
            "SELECT idCliente, email FROM clientes WHERE LOWER(email) = ? AND activo = TRUE LIMIT 1",
            [email]
        );

        if (clientes.length === 0) {
            return res.status(200).json({ message: GENERIC_SEND_MESSAGE });
        }

        const [existing] = await pool.query<RowDataPacket[]>(
            "SELECT TIMESTAMPDIFF(SECOND, createdAt, NOW()) AS elapsedSeconds FROM password_reset_codes WHERE email = ? LIMIT 1",
            [email]
        );

        if (existing.length > 0 && Number(existing[0].elapsedSeconds) < OTP_COOLDOWN_SECONDS) {
            const remaining = OTP_COOLDOWN_SECONDS - Number(existing[0].elapsedSeconds);
            return res.status(429).json({
                error: `Debe esperar ${remaining} segundos antes de solicitar un nuevo código`
            });
        }

        const code = crypto.randomInt(100000, 1000000).toString();
        const codeHash = sha256Hex(code);

        await pool.execute(
            `INSERT INTO password_reset_codes (email, codeHash, resetTokenHash, expiresAt, attempts, verified, createdAt)
             VALUES (?, ?, NULL, DATE_ADD(NOW(), INTERVAL ? MINUTE), 0, 0, NOW())
             ON DUPLICATE KEY UPDATE
               codeHash = VALUES(codeHash),
               resetTokenHash = NULL,
               expiresAt = VALUES(expiresAt),
               attempts = 0,
               verified = 0,
               createdAt = NOW()`,
            [email, codeHash, OTP_TTL_MINUTES]
        );

        try {
            await transporter.sendMail({
                from: process.env.EMAIL_USER,
                to: email,
                subject: "Código de recuperación de contraseña",
                html: `
                    <h2>Código de recuperación</h2>
                    <p>El código de verificación es: <strong>${code}</strong></p>
                    <p>Este código expira en ${OTP_TTL_MINUTES} minutos.</p>
                `
            });
        } catch (mailError) {
            console.error("Error enviando email de recuperación:", mailError);
            await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [email]);
            return res.status(503).json({ error: "No se pudo enviar el correo de recuperación. Intente nuevamente." });
        }

        return res.status(200).json({ message: GENERIC_SEND_MESSAGE });
    } catch (error) {
        console.error("Error en sendCode:", error);
        return res.status(500).json({ error: "Error interno del servidor" });
    }
}

async function verifyCode(req: Request, res: Response) {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const code = String(req.body?.code || "").trim();

    if (!email || !code) {
        return res.status(400).json({ error: "Email y código son requeridos" });
    }

    try {
        const [rows] = await pool.query<RowDataPacket[]>(
            "SELECT email, codeHash, expiresAt, (expiresAt < NOW()) AS isExpired, attempts FROM password_reset_codes WHERE email = ? LIMIT 1",
            [email]
        );

        if (rows.length === 0) {
            return res.status(400).json({ error: "Código no encontrado o expirado" });
        }

        const record = rows[0];

        if (Number(record.isExpired) === 1) {
            await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [email]);
            return res.status(400).json({ error: "Código expirado" });
        }

        if (Number(record.attempts) >= MAX_OTP_ATTEMPTS) {
            await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [email]);
            return res.status(429).json({ error: "Demasiados intentos fallidos. Solicite un nuevo código" });
        }

        if (!safeHexEqual(sha256Hex(code), String(record.codeHash))) {
            const nextAttempts = Number(record.attempts) + 1;
            if (nextAttempts >= MAX_OTP_ATTEMPTS) {
                await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [email]);
                return res.status(429).json({ error: "Demasiados intentos fallidos. Solicite un nuevo código" });
            }
            await pool.execute(
                "UPDATE password_reset_codes SET attempts = ? WHERE email = ?",
                [nextAttempts, email]
            );
            return res.status(400).json({ error: "Código incorrecto" });
        }

        const resetToken = crypto.randomBytes(32).toString("hex");
        const resetTokenHash = sha256Hex(resetToken);

        await pool.execute(
            "UPDATE password_reset_codes SET verified = 1, resetTokenHash = ? WHERE email = ?",
            [resetTokenHash, email]
        );

        return res.status(200).json({
            message: "Código verificado correctamente",
            resetToken
        });
    } catch (error) {
        console.error("Error en verifyCode:", error);
        return res.status(500).json({ error: "Error interno del servidor" });
    }
}

async function resetPassword(req: Request, res: Response) {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const newPassword = String(req.body?.newPassword || "");
    const resetToken = typeof req.body?.resetToken === "string" ? req.body.resetToken.trim() : "";
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";

    if (!email || !newPassword) {
        return res.status(400).json({ error: "Email y nueva contraseña son requeridos" });
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({
            error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`
        });
    }

    if (!resetToken && !code) {
        return res.status(400).json({ error: "Debe verificar el código primero" });
    }

    try {
        const [rows] = await pool.query<RowDataPacket[]>(
            "SELECT email, codeHash, resetTokenHash, expiresAt, (expiresAt < NOW()) AS isExpired, attempts, verified FROM password_reset_codes WHERE email = ? LIMIT 1",
            [email]
        );

        if (rows.length === 0) {
            return res.status(400).json({ error: "Debe verificar el código primero" });
        }

        const record = rows[0];

        if (Number(record.isExpired) === 1) {
            await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [email]);
            return res.status(400).json({ error: "Código expirado" });
        }

        if (Number(record.verified) !== 1) {
            return res.status(400).json({ error: "Debe verificar el código primero" });
        }

        const tokenValid = resetToken && record.resetTokenHash
            ? safeHexEqual(sha256Hex(resetToken), String(record.resetTokenHash))
            : false;
        const codeValid = !resetToken && code
            ? safeHexEqual(sha256Hex(code), String(record.codeHash))
            : false;

        if (!tokenValid && !codeValid) {
            return res.status(400).json({ error: "Token o código de recuperación inválido" });
        }

        const [clientes] = await pool.query<RowDataPacket[]>(
            "SELECT idCliente FROM clientes WHERE LOWER(email) = ? AND activo = TRUE LIMIT 1",
            [email]
        );

        if (clientes.length === 0) {
            return res.status(404).json({ error: "Cliente no encontrado" });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await pool.execute(
            "UPDATE clientes SET passwordHash = ? WHERE idCliente = ? AND activo = TRUE",
            [hashedPassword, clientes[0].idCliente]
        );

        await pool.execute("DELETE FROM password_reset_codes WHERE email = ?", [email]);

        return res.status(200).json({ message: "Contraseña actualizada correctamente" });
    } catch (error) {
        console.error("Error en resetPassword:", error);
        return res.status(500).json({ error: "Error al actualizar contraseña" });
    }
}

export { sendCode, verifyCode, resetPassword };
