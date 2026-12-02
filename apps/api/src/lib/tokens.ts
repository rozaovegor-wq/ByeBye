import { SignJWT, jwtVerify } from 'jose';
import { config } from '../config.js';

const secret = new TextEncoder().encode(config.JWT_SECRET);

export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_DAYS = 30;
export const ADMIN_TTL_SEC = 12 * 60 * 60;

export type TokenKind = 'user' | 'admin';

export async function signAccessToken(sub: string, kind: TokenKind, sessionId?: string): Promise<string> {
  return new SignJWT({ kind, sid: sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(`${kind === 'admin' ? ADMIN_TTL_SEC : ACCESS_TTL_SEC}s`)
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<{ sub: string; kind: TokenKind; sid?: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string') return null;
    return { sub: payload.sub, kind: payload.kind as TokenKind, sid: payload.sid as string | undefined };
  } catch {
    return null;
  }
}
