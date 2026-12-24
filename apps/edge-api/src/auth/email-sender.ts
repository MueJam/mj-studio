import type { AuthEmailMessage, AuthEmailSender } from "./better-auth";

export interface OtpEmailAdapter {
  sendOtp(to: string, code: string, purpose: string): Promise<void>;
}

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly user: string;
  readonly password: string;
  readonly from: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatSmtpLine(value: string): string {
  return value.replaceAll("\r", "").replaceAll("\n", "");
}

function readSmtpConfig(env: Record<string, string | undefined>): SmtpConfig | null {
  const host = env.MAIL_HOST?.trim() ?? "";
  const user = env.MAIL_USER?.trim() ?? "";
  const password = env.MAIL_PASSWORD ?? "";
  const from = env.AUTH_EMAIL_FROM?.trim() || user;
  if (host.length === 0 || user.length === 0 || password.length === 0 || from.length === 0) {
    return null;
  }
  const rawPort = Number(env.MAIL_PORT?.trim() || "465");
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65_535 ? rawPort : 465;
  const secure = env.MAIL_SECURE?.trim().toLowerCase() !== "false";
  return { host, port, secure, user, password, from };
}

function createResendSender(apiKey: string, from: string): AuthEmailSender {
  return {
    async send(message: AuthEmailMessage): Promise<void> {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
      if (!response.ok) {
        throw new Error(`Auth email delivery failed with status ${response.status}.`);
      }
    },
  };
}

interface SmtpSocket {
  write(data: string): boolean;
  end(): void;
  on(event: "data", listener: (chunk: Uint8Array) => void): this;
  on(event: "error", listener: (err: Error) => void): this;
}

async function openSmtpSocket(cfg: SmtpConfig): Promise<SmtpSocket> {
  if (cfg.secure) {
    const tls = await import("node:tls");
    return await new Promise<SmtpSocket>((resolve, reject) => {
      const socket = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }, () =>
        resolve(socket),
      );
      socket.once("error", reject);
    });
  }
  const net = await import("node:net");
  return await new Promise<SmtpSocket>((resolve, reject) => {
    const socket = net.connect({ host: cfg.host, port: cfg.port }, () => resolve(socket));
    socket.once("error", reject);
  });
}

async function sendSmtpMessage(cfg: SmtpConfig, message: AuthEmailMessage): Promise<void> {
  const socket = await openSmtpSocket(cfg);
  const decoder = new TextDecoder();
  let buffer = "";
  const waiters: Array<(line: string) => void> = [];

  socket.on("data", (chunk) => {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\r\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length >= 4 && line[3] === " ") {
        const next = waiters.shift();
        next?.(line);
      }
    }
  });

  const readReply = (): Promise<string> =>
    new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("SMTP reply timeout.")), 10_000);
      waiters.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
    });

  const expectCode = async (prefixes: readonly string[], step: string): Promise<void> => {
    const reply = await readReply();
    if (!prefixes.some((p) => reply.startsWith(p))) {
      throw new Error(`SMTP ${step} rejected with: ${reply.slice(0, 64)}`);
    }
  };

  try {
    await expectCode(["220"], "greeting");
    socket.write(`EHLO ${formatSmtpLine(cfg.host)}\r\n`);
    await expectCode(["250"], "EHLO");
    socket.write("AUTH LOGIN\r\n");
    await expectCode(["334"], "AUTH LOGIN");
    socket.write(`${btoa(cfg.user)}\r\n`);
    await expectCode(["334"], "AUTH user");
    socket.write(`${btoa(cfg.password)}\r\n`);
    await expectCode(["235"], "AUTH password");
    socket.write(`MAIL FROM:<${formatSmtpLine(cfg.from)}>\r\n`);
    await expectCode(["250"], "MAIL FROM");
    socket.write(`RCPT TO:<${formatSmtpLine(message.to)}>\r\n`);
    await expectCode(["250", "251"], "RCPT TO");
    socket.write("DATA\r\n");
    await expectCode(["354"], "DATA");
    const body = [
      `From: ${formatSmtpLine(cfg.from)}`,
      `To: ${formatSmtpLine(message.to)}`,
      `Subject: ${formatSmtpLine(message.subject)}`,
      "MIME-Version: 1.0",
      'Content-Type: text/html; charset="utf-8"',
      "",
      message.html.replaceAll("\r\n.", "\r\n.."),
      ".",
      "",
    ].join("\r\n");
    socket.write(body);
    await expectCode(["250"], "message body");
    socket.write("QUIT\r\n");
  } finally {
    socket.end();
  }
}

function createSmtpSender(cfg: SmtpConfig): AuthEmailSender {
  return {
    send: (message) => sendSmtpMessage(cfg, message),
  };
}

function createDevConsoleSender(): AuthEmailSender {
  return {
    async send(message: AuthEmailMessage): Promise<void> {
      process.stdout.write(
        `[auth-email:dev] to=${message.to} subject=${message.subject} text=${message.text}\n`,
      );
    },
  };
}

/**
 * Resolves the auth email transport in priority order:
 * 1. Resend API (`RESEND_API_KEY` + `AUTH_EMAIL_FROM`)
 * 2. SMTP (`MAIL_HOST` + `MAIL_USER` + `MAIL_PASSWORD`)
 * 3. Dev console logger when `NODE_ENV !== "production"` (fails closed in production)
 */
export function createUnifiedEmailSender(env: Record<string, string | undefined>): AuthEmailSender {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const from = env.AUTH_EMAIL_FROM?.trim() ?? "";
  if (apiKey.length > 0 && from.length > 0) {
    return createResendSender(apiKey, from);
  }
  const smtp = readSmtpConfig(env);
  if (smtp !== null) {
    return createSmtpSender(smtp);
  }
  if (env.NODE_ENV?.trim().toLowerCase() === "production") {
    throw new Error(
      "Production requires either RESEND_API_KEY+AUTH_EMAIL_FROM or MAIL_HOST+MAIL_USER+MAIL_PASSWORD.",
    );
  }
  return createDevConsoleSender();
}

export function createOtpEmailAdapter(sender: AuthEmailSender): OtpEmailAdapter {
  return {
    async sendOtp(to: string, code: string, purpose: string): Promise<void> {
      const isReset = purpose === "reset_password";
      const subject = isReset
        ? "Reset your Muejam Studio password — رمز إعادة تعيين كلمة المرور"
        : "Your Muejam Studio verification code — رمز التحقق من حسابك";
      const safeCode = escapeHtml(code);
      const actionAr = isReset ? "إعادة تعيين كلمة المرور" : "تفعيل حسابك";
      const actionEn = isReset ? "reset your password" : "verify your account";
      await sender.send({
        to,
        subject,
        text: `Your Muejam Studio code to ${actionEn} is: ${code} (valid for 15 minutes).`,
        html: [
          '<div dir="rtl" style="font-family:sans-serif;max-width:480px;margin:auto;padding:24px">',
          `<h2>${actionAr} — Muejam Studio</h2>`,
          "<p>استخدم الرمز التالي خلال 15 دقيقة:</p>",
          `<p style="font-size:32px;letter-spacing:8px;font-weight:bold">${safeCode}</p>`,
          `<p dir="ltr" style="color:#666;font-size:13px">Use code ${safeCode} to ${actionEn}. Valid for 15 minutes.</p>`,
          "</div>",
        ].join(""),
      });
    },
  };
}
