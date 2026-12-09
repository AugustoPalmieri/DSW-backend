import { Request, Response } from 'express';
import transporter from '../mailService.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const enviarFormulario = async (req: Request, res: Response) => {
  const firstName = typeof req.body?.firstName === 'string' ? req.body.firstName.trim() : '';
  const lastName = typeof req.body?.lastName === 'string' ? req.body.lastName.trim() : '';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

  if (!firstName || !phone || !email || !message) {
    return res.status(400).json({
      message: 'Nombre, teléfono, correo y mensaje son obligatorios',
    });
  }

  if (!EMAIL_REGEX.test(email)) {
    return res.status(400).json({
      message: 'El correo electrónico ingresado no es válido',
    });
  }

  if (
    firstName.length > 80 ||
    lastName.length > 80 ||
    phone.length > 30 ||
    email.length > 120 ||
    message.length > 2000
  ) {
    return res.status(400).json({
      message: 'Uno o más campos exceden la longitud máxima permitida',
    });
  }

  const recipient = (process.env.ADMIN_EMAIL || process.env.EMAIL_USER || '').trim();
  const sender = (process.env.EMAIL_USER || recipient).trim();

  if (!recipient || !sender) {
    return res.status(500).json({
      message: 'El servicio de correo no está configurado',
    });
  }

  const fullName = lastName ? `${firstName} ${lastName}` : firstName;

  try {
    await transporter.sendMail({
      from: `"Formulario de Contacto" <${sender}>`,
      to: recipient,
      replyTo: email,
      subject: 'Nuevo mensaje del formulario de contacto',
      html: `
        <h1>Nuevo mensaje recibido</h1>
        <p><strong>Nombre:</strong> ${escapeHtml(fullName)}</p>
        <p><strong>Teléfono:</strong> ${escapeHtml(phone)}</p>
        <p><strong>Correo:</strong> ${escapeHtml(email)}</p>
        <p><strong>Mensaje:</strong></p>
        <p>${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>
      `,
    });

    return res.status(200).json({ message: 'Correo enviado con éxito' });
  } catch (error) {
    console.error('Error al enviar el correo de contacto:', error);
    return res.status(500).json({
      message: 'Error al enviar el correo',
    });
  }
};
