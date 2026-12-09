import request from 'supertest';
import { app } from '../app.js';
import transporter from '../mailService.js';

describe('Contacto API', () => {
  const sendMailMock = transporter.sendMail as jest.Mock;
  const originalEmailUser = process.env.EMAIL_USER;
  const originalAdminEmail = process.env.ADMIN_EMAIL;

  beforeEach(() => {
    sendMailMock.mockClear();
    process.env.EMAIL_USER = originalEmailUser || 'email@gmail.com';
    process.env.ADMIN_EMAIL = originalAdminEmail || 'admin@ejemplo.com';
  });

  afterAll(() => {
    process.env.EMAIL_USER = originalEmailUser;
    process.env.ADMIN_EMAIL = originalAdminEmail;
  });

  it('debe responder 400 si faltan campos obligatorios', async () => {
    const res = await request(app).post('/api/contacto').send({
      firstName: 'Ana',
      email: 'ana@ejemplo.com',
    });

    expect(res.status).toBe(400);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it('debe responder 400 si el correo electrónico es inválido', async () => {
    const res = await request(app).post('/api/contacto').send({
      firstName: 'Ana',
      lastName: 'Pérez',
      phone: '3415550000',
      email: 'correo-invalido',
      message: 'Consulta de prueba',
    });

    expect(res.status).toBe(400);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it('debe enviar el correo escapando HTML y usando replyTo', async () => {
    const res = await request(app).post('/api/contacto').send({
      firstName: '<b>Ana</b>',
      lastName: 'Pérez',
      phone: '3415550000',
      email: 'ana@ejemplo.com',
      message: '<script>alert(1)</script>\nHola',
    });

    expect(res.status).toBe(200);
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    const mailArg = sendMailMock.mock.calls[0][0];
    expect(mailArg.replyTo).toBe('ana@ejemplo.com');
    expect(mailArg.html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(mailArg.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;<br>Hola');
    expect(mailArg.html).not.toContain('<script>');
  });

  it('debe responder 500 sin exponer detalles internos ante fallo de envío', async () => {
    const consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    sendMailMock.mockRejectedValueOnce(new Error('SMTP credentials secret'));

    const res = await request(app).post('/api/contacto').send({
      firstName: 'Ana',
      lastName: 'Pérez',
      phone: '3415550000',
      email: 'ana@ejemplo.com',
      message: 'Consulta de prueba',
    });

    consoleErrorSpy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Error al enviar el correo');
    expect(res.body.error).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('SMTP credentials secret');
  });
});
