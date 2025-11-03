const nodemailer = require("nodemailer");

let transporter;

const getTransporter = () => {
  if (transporter) return transporter;

  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASS,
    SMTP_SECURE = "false",
  } = process.env;

  if (!SMTP_HOST) {
    throw new Error(
      "SMTP configuration missing. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS."
    );
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === "true",
    auth: SMTP_USER
      ? {
          user: SMTP_USER,
          pass: SMTP_PASS,
        }
      : undefined,
  });

  return transporter;
};

const sendMail = async ({ to, subject, html }) => {
  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  if (!from) {
    throw new Error("MAIL_FROM or SMTP_USER must be set to send emails.");
  }

  const transport = getTransporter();
  return transport.sendMail({ from, to, subject, html });
};

module.exports = { sendMail };
