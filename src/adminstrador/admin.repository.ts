import { Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../shared/db/conn.mysql.js';
import transporter from '../mailService.js';

const ADMIN_OTP_TTL_MINUTES = 10;
const MAX_ADMIN_OTP_ATTEMPTS = 5;

async function resolveAdminEmail(requestedEmail?: string): Promise<string | null> {
  const explicit = requestedEmail?.trim();
  if (explicit) return explicit;

  for (const candidate of [process.env.ADMIN_EMAIL?.trim(), process.env.EMAIL_USER?.trim()]) {
    if (!candidate) continue;
    const [matched] = await pool.query<RowDataPacket[]>(
      'SELECT email FROM administradores WHERE email = ? LIMIT 1',
      [candidate]
    );
    if (matched.length > 0) return String(matched[0].email);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT email FROM administradores ORDER BY id DESC LIMIT 1'
  );
  return rows.length > 0 ? String(rows[0].email) : null;
}

export const enviarCodigo = async (req: Request, res: Response) => {
  try {
    const requestedEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const adminEmail = await resolveAdminEmail(requestedEmail);
    if (!adminEmail) {
      return res.status(404).json({ success: false, message: 'No hay administrador configurado.' });
    }

    const recipientEmail = requestedEmail || process.env.ADMIN_EMAIL?.trim() || process.env.EMAIL_USER?.trim() || adminEmail;

    const codigo = crypto.randomInt(100000, 1000000).toString();
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE administradores
       SET codigo = ?, codigoExpira = DATE_ADD(NOW(), INTERVAL ? MINUTE), intentosFallidos = 0
       WHERE email = ?`,
      [codigo, ADMIN_OTP_TTL_MINUTES, adminEmail]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Administrador no encontrado.' });
    }

    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: recipientEmail,
        subject: 'Código de Verificación',
        text: `El código de verificación es: ${codigo}. Expira en ${ADMIN_OTP_TTL_MINUTES} minutos.`,
      });
    } catch (mailError) {
      console.error('Error enviando código de administrador:', mailError);
      await pool.execute(
        'UPDATE administradores SET codigo = NULL, codigoExpira = NULL, intentosFallidos = 0 WHERE email = ?',
        [adminEmail]
      );
      return res.status(503).json({ success: false, message: 'No se pudo enviar el código por correo.' });
    }

    return res.status(200).json({ success: true, message: 'Código enviado al correo.' });
  } catch (error) {
    console.error('Error en enviarCodigo:', error);
    return res.status(500).json({ success: false, message: 'Error al enviar el código.' });
  }
};

export const verificarCodigo = async (req: Request, res: Response) => {
  const codigo = String(req.body?.codigo || '').trim();

  if (!codigo) {
    return res.status(400).json({ success: false, message: 'El código es obligatorio.' });
  }

  try {
    const adminEmail = await resolveAdminEmail(req.body?.email);
    if (!adminEmail) {
      return res.status(404).json({ success: false, message: 'Administrador no encontrado.' });
    }

    const [results] = await pool.execute<RowDataPacket[]>(
      `SELECT id, email, codigo, codigoExpira,
              (codigoExpira IS NOT NULL AND codigoExpira < NOW()) AS isExpired,
              intentosFallidos
       FROM administradores
       WHERE email = ?
       LIMIT 1`,
      [adminEmail]
    );

    if (results.length === 0) {
      return res.status(404).json({ success: false, message: 'Administrador no encontrado.' });
    }

    const admin = results[0];

    if (!admin.codigo) {
      return res.status(400).json({ success: false, message: 'No hay un código activo. Solicite uno nuevo.' });
    }

    if (Number(admin.isExpired) === 1) {
      await pool.execute(
        'UPDATE administradores SET codigo = NULL, codigoExpira = NULL, intentosFallidos = 0 WHERE id = ?',
        [admin.id]
      );
      return res.status(400).json({ success: false, message: 'Código expirado. Solicite uno nuevo.' });
    }

    const intentos = Number(admin.intentosFallidos || 0);
    if (intentos >= MAX_ADMIN_OTP_ATTEMPTS) {
      await pool.execute(
        'UPDATE administradores SET codigo = NULL, codigoExpira = NULL, intentosFallidos = 0 WHERE id = ?',
        [admin.id]
      );
      return res.status(429).json({ success: false, message: 'Demasiados intentos fallidos. Solicite un nuevo código.' });
    }

    if (String(admin.codigo) !== codigo) {
      const nextIntentos = intentos + 1;
      if (nextIntentos >= MAX_ADMIN_OTP_ATTEMPTS) {
        await pool.execute(
          'UPDATE administradores SET codigo = NULL, codigoExpira = NULL, intentosFallidos = 0 WHERE id = ?',
          [admin.id]
        );
        return res.status(429).json({ success: false, message: 'Demasiados intentos fallidos. Solicite un nuevo código.' });
      }
      await pool.execute(
        'UPDATE administradores SET intentosFallidos = ? WHERE id = ?',
        [nextIntentos, admin.id]
      );
      return res.status(400).json({ success: false, message: 'Código inválido.' });
    }

    if (!process.env.JWT_SECRET?.trim()) {
      console.error('JWT_SECRET no definido en el entorno');
      return res.status(500).json({ success: false, message: 'Error de configuración de autenticación.' });
    }

    await pool.execute(
      'UPDATE administradores SET codigo = NULL, codigoExpira = NULL, intentosFallidos = 0 WHERE id = ?',
      [admin.id]
    );

    const token = jwt.sign(
      { email: admin.email, rol: 'admin' },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.status(200).json({
      success: true,
      message: 'Código verificado correctamente.',
      token,
    });
  } catch (error) {
    console.error('Error en verificarCodigo:', error);
    return res.status(500).json({ success: false, message: 'Error al verificar el código.' });
  }
};
