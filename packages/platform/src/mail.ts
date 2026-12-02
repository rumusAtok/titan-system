/**
 * Local mail catcher transport. Infrastructure only: it speaks SMTP to a mail catcher on this
 * machine (Mailpit) and refuses any other host, so nothing leaves the machine (rule 15).
 * A real relay needs explicit authorisation and is intentionally not wired up.
 */

/** Hosts the mail-catcher transport may connect to. A local catcher only, never a real relay. */
export const MAIL_CATCHER_HOSTS = ['mailpit', 'localhost', '127.0.0.1'];

/** Minimal SMTP dialogue (RFC 5321) for a local mail catcher: no TLS, no authentication. */
export async function smtpSend(opts: { host: string; port: number; from: string; to: string; subject: string; body: string; timeoutMs?: number }): Promise<void> {
  const { connect } = await import('node:net');
  const socket = connect({ host: opts.host, port: opts.port });
  socket.setEncoding('utf8');
  socket.setTimeout(opts.timeoutMs ?? 10_000);
  let buffer = '';
  const waiters: ((line: string) => void)[] = [];
  const failures: ((err: Error) => void)[] = [];
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    // A reply ends with a line whose 4th character is a space ("250 ok"); "250-..." lines continue it.
    let m: RegExpExecArray | null;
    while ((m = /^(\d{3}) [^\r\n]*\r?\n/m.exec(buffer))) {
      const end = m.index + m[0].length;
      const reply = buffer.slice(0, end);
      buffer = buffer.slice(end);
      waiters.shift()?.(reply);
    }
  });
  const fail = (err: Error) => failures.forEach((f) => f(err));
  socket.on('error', fail);
  socket.on('timeout', () => {
    fail(new Error('SMTP timeout'));
    socket.destroy();
  });
  const reply = () =>
    new Promise<string>((resolve, reject) => {
      waiters.push(resolve);
      failures.push(reject);
    });
  const expect = async (code: string, send?: string) => {
    const pending = reply();
    if (send !== undefined) socket.write(`${send}\r\n`);
    const r = await pending;
    if (!r.startsWith(code)) throw new Error(`SMTP: expected ${code}, got ${r.trim()}`);
  };
  const header = (s: string) => s.replace(/[\r\n]+/g, ' ');
  try {
    await expect('220');
    await expect('250', 'EHLO titan.local');
    await expect('250', `MAIL FROM:<${opts.from}>`);
    await expect('250', `RCPT TO:<${opts.to}>`);
    await expect('354', 'DATA');
    const body = opts.body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const message = [
      `From: TITAN <${opts.from}>`,
      `To: <${opts.to}>`,
      `Subject: ${header(opts.subject)}`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      body,
      '.',
    ].join('\r\n');
    await expect('250', message);
    await expect('221', 'QUIT').catch(() => undefined);
  } finally {
    socket.end();
  }
}

export interface LocalMailer {
  send(message: { to: string; subject: string; body: string }): Promise<void>;
}

/**
 * The local mail catcher when `EMAIL_ADAPTER=mailpit`, otherwise `null` (the caller then shows
 * the message on screen instead). Throws when the configured host is not a local catcher.
 */
export function localMailer(env: NodeJS.ProcessEnv = process.env): LocalMailer | null {
  if (env.EMAIL_ADAPTER !== 'mailpit') return null;
  const host = env.MAIL_CATCHER_HOST ?? 'mailpit';
  if (!MAIL_CATCHER_HOSTS.includes(host)) throw new Error(`MAIL_CATCHER_HOST '${host}' is not a local mail catcher (allowed: ${MAIL_CATCHER_HOSTS.join(', ')})`);
  const port = Number(env.MAIL_CATCHER_PORT ?? 1025);
  const from = env.MAIL_FROM ?? 'no-reply@titan.example';
  return { send: (m) => smtpSend({ host, port, from, ...m }) };
}
