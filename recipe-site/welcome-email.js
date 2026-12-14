const nodemailer = require("nodemailer");
const path = require("node:path");

const DEFAULT_SITE_URL = "https://mobileapp-two-wheat.vercel.app";
const LOGO_PATH = path.join(__dirname, "..", "assets", "icon.png");

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;"
    })[character]);
}

function createWelcomeEmailSender({
    env = process.env,
    createTransport = nodemailer.createTransport,
    logger = console,
    logoPath = LOGO_PATH
} = {}) {
    return async function sendWelcomeEmail(user) {
        const host = env.SMTP_HOST;
        const port = Number(env.SMTP_PORT);
        const from = env.EMAIL_FROM;
        const username = env.SMTP_USER;
        const password = env.SMTP_PASSWORD;
        const hasAnyMailConfig = [host, env.SMTP_PORT, from, username, password].some(Boolean);

        if (!hasAnyMailConfig) {
            return { status: "not-configured" };
        }
        if (
            !host ||
            !Number.isInteger(port) ||
            port < 1 ||
            port > 65535 ||
            !from ||
            /[\r\n]/.test(from) ||
            Boolean(username) !== Boolean(password)
        ) {
            logger.error("Welcome email SMTP configuration is incomplete or invalid.");
            return { status: "failed" };
        }

        try {
            const siteUrl = new URL(env.PUBLIC_SITE_URL || DEFAULT_SITE_URL);
            if (!["http:", "https:"].includes(siteUrl.protocol)) {
                throw new Error("The public website URL must use HTTP or HTTPS.");
            }
            const firstName = user.name.trim().split(/\s+/)[0] || "chef";
            const safeFirstName = escapeHtml(firstName);
            const safeSiteUrl = escapeHtml(siteUrl.href);
            const transporter = createTransport({
                host,
                port,
                secure: env.SMTP_SECURE === "true" || (env.SMTP_SECURE !== "false" && port === 465),
                connectionTimeout: 5000,
                greetingTimeout: 5000,
                socketTimeout: 10000,
                ...(username ? { auth: { user: username, pass: password } } : {})
            });

            await transporter.sendMail({
                from,
                to: user.email,
                subject: "Welcome to Luma Eats!",
                text: `Hello ${firstName},\n\nThanks for creating a Luma Eats account. We're glad you're here. Discover local favorites and browse 200 recipes at The Gathered Table.\n\nExplore Luma Eats: ${siteUrl.href}\n\nWith love,\nThe Luma Eats team`,
                html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f8f6f2;color:#292b27;font-family:Arial,sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8f6f2;padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:20px;padding:32px">
          <tr><td align="center">
            <img src="cid:luma-eats-logo" width="88" height="88" alt="Luma Eats logo" style="display:block;border-radius:18px">
            <h1 style="margin:22px 0 12px;color:#a94f37;font-size:28px">Welcome to Luma Eats, ${safeFirstName}!</h1>
            <p style="font-size:16px;line-height:1.6">Thanks for creating an account. We're happy to have you at our table.</p>
            <p style="font-size:15px;line-height:1.7">Discover local favorites, keep your delivery details close, and find inspiration in 200 recipes from The Gathered Table.</p>
            <a href="${safeSiteUrl}" style="display:inline-block;margin:14px 0 20px;padding:14px 22px;border-radius:12px;background:#a94f37;color:#fff;font-size:15px;font-weight:bold;text-decoration:none">Explore Luma Eats</a>
            <p style="margin:8px 0 0;color:#6b6d66;font-size:14px">With love,<br>The Luma Eats team</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
                attachments: [{
                    filename: "luma-eats-logo.png",
                    path: logoPath,
                    cid: "luma-eats-logo"
                }]
            });
            return { status: "sent" };
        } catch (error) {
            logger.error("Welcome email delivery failed.", error.code || "unknown");
            return { status: "failed" };
        }
    };
}

function createPasswordResetEmailSender({
    env = process.env,
    createTransport = nodemailer.createTransport,
    logger = console,
    logoPath = LOGO_PATH
} = {}) {
    const host = env.SMTP_HOST;
    const port = Number(env.SMTP_PORT);
    const from = env.EMAIL_FROM;
    const username = env.SMTP_USER;
    const password = env.SMTP_PASSWORD;
    const isConfigured = Boolean(
        host &&
        Number.isInteger(port) &&
        port >= 1 &&
        port <= 65535 &&
        from &&
        !/[\r\n]/.test(from) &&
        Boolean(username) === Boolean(password)
    );

    async function sendPasswordResetEmail(user, code) {
        if (!isConfigured) {
            return { status: "not-configured" };
        }

        try {
            const transporter = createTransport({
                host,
                port,
                secure: env.SMTP_SECURE === "true" || (env.SMTP_SECURE !== "false" && port === 465),
                connectionTimeout: 5000,
                greetingTimeout: 5000,
                socketTimeout: 10000,
                ...(username ? { auth: { user: username, pass: password } } : {})
            });
            await transporter.sendMail({
                from,
                to: user.email,
                subject: "Your Luma Eats password reset code",
                text: `Your Luma Eats password reset code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
                html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f8f6f2;color:#292b27;font-family:Arial,sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8f6f2;padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:20px;padding:32px">
          <tr><td align="center">
            <img src="cid:luma-eats-logo" width="72" height="72" alt="Luma Eats logo" style="display:block;border-radius:16px">
            <h1 style="margin:22px 0 12px;color:#a94f37;font-size:26px">Reset your password</h1>
            <p style="font-size:16px;line-height:1.6">Enter this verification code in Luma Eats to choose a new password:</p>
            <p style="margin:24px 0;padding:16px;border-radius:12px;background:#f8f6f2;color:#292b27;font-size:30px;font-weight:bold;letter-spacing:8px">${code}</p>
            <p style="font-size:14px;line-height:1.6;color:#6b6d66">This code expires in 10 minutes. If you did not request a password reset, you can ignore this email.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
                attachments: [{
                    filename: "luma-eats-logo.png",
                    path: logoPath,
                    cid: "luma-eats-logo"
                }]
            });
            return { status: "sent" };
        } catch (error) {
            logger.error("Password reset email delivery failed.", error.code || "unknown");
            return { status: "failed" };
        }
    }

    sendPasswordResetEmail.isConfigured = () => isConfigured;
    return sendPasswordResetEmail;
}

module.exports = { createPasswordResetEmailSender, createWelcomeEmailSender };
