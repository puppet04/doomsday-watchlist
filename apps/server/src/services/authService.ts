import crypto from 'node:crypto';
import { HOST_PIN_RATE_LIMIT } from '@doomsday/shared';
import { AppError } from '../errors.js';

export interface SessionTokenPayload {
  participantId: string;
  roomCode: string;
  iat: number;
}

export function hashHostPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyHostPin(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function signSessionToken(payload: SessionTokenPayload, secret: string): string {
  const body = toBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export function verifySessionToken(
  token: string,
  secret: string,
  now: number = Date.now()
): SessionTokenPayload | null {
  if (typeof token !== 'string' || token.trim().length === 0) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [body, sig] = parts;
  if (!body || !sig) {
    return null;
  }

  try {
    const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const providedBuf = Buffer.from(sig, 'utf8');
    if (expectedBuf.length !== providedBuf.length) {
      return null;
    }
    if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<SessionTokenPayload>;
    if (
      typeof parsed.participantId !== 'string' ||
      parsed.participantId.length === 0 ||
      typeof parsed.roomCode !== 'string' ||
      parsed.roomCode.length === 0 ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      parsed.iat <= 0 ||
      now - parsed.iat > SESSION_MAX_AGE_MS ||
      parsed.iat > now + MAX_CLOCK_SKEW_MS
    ) {
      return null;
    }
    return {
      participantId: parsed.participantId,
      roomCode: parsed.roomCode,
      iat: parsed.iat,
    };
  } catch {
    return null;
  }
}

export class PinRateLimiter {
  private static readonly MAX_BUCKETS = 4096;
  private readonly buckets = new Map<string, number[]>();

  private prune(key: string, now: number): number[] {
    const windowStart = now - HOST_PIN_RATE_LIMIT.windowMs;
    const list = (this.buckets.get(key) ?? []).filter((ts) => ts > windowStart);
    if (list.length === 0) {
      this.buckets.delete(key);
    } else {
      this.buckets.set(key, list);
    }
    return list;
  }

  private enforceCap(now: number): void {
    if (this.buckets.size < PinRateLimiter.MAX_BUCKETS) return;
    const windowStart = now - HOST_PIN_RATE_LIMIT.windowMs;
    for (const [k, timestamps] of this.buckets) {
      if (timestamps.every((ts) => ts <= windowStart)) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size >= PinRateLimiter.MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }

  assertAllowed(key: string, now: number = Date.now()): void {
    const attempts = this.prune(key, now);
    if (attempts.length >= HOST_PIN_RATE_LIMIT.maxAttempts) {
      throw new AppError('RATE_LIMITED');
    }
  }

  consumeAttempt(key: string, now: number = Date.now()): void {
    const attempts = this.prune(key, now);
    if (attempts.length >= HOST_PIN_RATE_LIMIT.maxAttempts) {
      throw new AppError('RATE_LIMITED');
    }
    if (!this.buckets.has(key)) {
      this.enforceCap(now);
    }
    attempts.push(now);
    this.buckets.set(key, attempts);
  }

  recordFailure(key: string, now: number = Date.now()): void {
    const attempts = this.prune(key, now);
    if (!this.buckets.has(key)) {
      this.enforceCap(now);
    }
    attempts.push(now);
    this.buckets.set(key, attempts);
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }
}

export class SlidingWindowRateLimiter {
  private static readonly MAX_BUCKETS = 4096;
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number
  ) {}

  private prune(key: string, now: number): number[] {
    const windowStart = now - this.windowMs;
    const list = (this.buckets.get(key) ?? []).filter((ts) => ts > windowStart);
    if (list.length === 0) {
      this.buckets.delete(key);
    } else {
      this.buckets.set(key, list);
    }
    return list;
  }

  private enforceCap(now: number): void {
    if (this.buckets.size < SlidingWindowRateLimiter.MAX_BUCKETS) return;
    const windowStart = now - this.windowMs;
    for (const [k, timestamps] of this.buckets) {
      if (timestamps.every((ts) => ts <= windowStart)) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size >= SlidingWindowRateLimiter.MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }

  assertAllowed(key: string, now: number = Date.now()): void {
    const attempts = this.prune(key, now);
    if (attempts.length >= this.maxAttempts) {
      throw new AppError('RATE_LIMITED');
    }
  }

  recordAttempt(key: string, now: number = Date.now()): void {
    const attempts = this.prune(key, now);
    if (!this.buckets.has(key)) {
      this.enforceCap(now);
    }
    attempts.push(now);
    this.buckets.set(key, attempts);
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }
}

export function generateInviteKey(): string {
  return crypto.randomBytes(16).toString('base64url');
}

export function verifyInviteKey(
  provided: string | undefined,
  expected: string | null | undefined
): boolean {
  if (!provided || !expected) return false;
  const trimmedProvided = provided.trim();
  if (!trimmedProvided) return false;
  const a = Buffer.from(trimmedProvided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isLoopbackIp(ip: string | undefined): boolean {
  if (!ip) return true;
  const normalized = ip.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  );
}

