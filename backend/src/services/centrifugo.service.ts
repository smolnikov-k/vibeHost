import jwt from 'jsonwebtoken';
import { config } from '../config';
import logger from './logger';

export function mintCentrifugoToken(userId: string, channels: string[]): string {
  if (!config.centrifugo.tokenSecret) {
    throw new Error('CENTRIFUGO_TOKEN_HMAC_SECRET is not configured');
  }
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: userId,
      channels,
      iat: now,
      exp: now + 3600,
    },
    config.centrifugo.tokenSecret,
    { algorithm: 'HS256' },
  );
}

export async function publishCentrifugo(channel: string, data: Record<string, unknown>): Promise<void> {
  if (!config.centrifugo.apiKey || !config.centrifugo.apiUrl) {
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${config.centrifugo.apiUrl}/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': config.centrifugo.apiKey,
      },
      body: JSON.stringify({ channel, data }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      logger.warn('Centrifugo publish failed', { channel, status: res.status, body: body.slice(0, 200) });
    }
  } catch (err) {
    logger.warn('Centrifugo publish error', {
      channel,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    clearTimeout(timeout);
  }
}
