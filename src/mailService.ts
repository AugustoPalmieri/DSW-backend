import 'dotenv/config';
import nodemailer from 'nodemailer';

const rejectUnauthorized =
  process.env.EMAIL_TLS_REJECT_UNAUTHORIZED !== 'false';

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
  tls: {
    rejectUnauthorized,
  },
});

export default transporter;
