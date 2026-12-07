declare module 'nodemailer' {
  interface TransportOptions {
    host?: string;
    port?: number;
    secure?: boolean;
    /** Skip STARTTLS even if the server offers it (plain loopback relay) */
    ignoreTLS?: boolean;
    auth?: { user: string; pass: string };
  }

  interface MailOptions {
    /** Extra RFC 5322 headers, e.g. List-Unsubscribe */
    headers?: Record<string, string>;
    from?: string;
    to?: string;
    subject?: string;
    text?: string;
    html?: string;
  }

  interface Transporter {
    sendMail(options: MailOptions): Promise<{ messageId: string }>;
    verify(): Promise<true>;
  }

  function createTransport(options: TransportOptions): Transporter;

  export default { createTransport };
}
