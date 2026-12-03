import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as dns from 'dns';
import { PrismaClient } from '@prisma/client';

const TRANSIENT_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028']);

export function isTransientDbConnectionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; errorCode?: unknown; message?: unknown };
  const code =
    typeof errObj.code === 'string'
      ? errObj.code
      : typeof errObj.errorCode === 'string'
        ? errObj.errorCode
        : undefined;
  if (code && TRANSIENT_PRISMA_CODES.has(code)) {
    return true;
  }
  const msg = typeof errObj.message === 'string' ? errObj.message : '';
  return /Can't reach database server|Server has closed the connection|Timed out fetching a new connection|Connection terminated unexpectedly|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|P1001|P1002/i.test(
    msg,
  );
}

export async function withDbConnectionRetry<T>(operation: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientDbConnectionError(error)) {
        throw error;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, attempt * 400));
    }
  }
}

function buildSafeDatabaseUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('pooler.supabase.com')) {
      if (parsed.port === '6543' && !parsed.searchParams.has('pgbouncer')) {
        parsed.searchParams.set('pgbouncer', 'true');
      }
      if (!parsed.searchParams.has('sslmode')) {
        parsed.searchParams.set('sslmode', 'require');
      }
      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', parsed.port === '6543' ? '10' : '5');
      }
      if (!parsed.searchParams.has('pool_timeout')) {
        parsed.searchParams.set('pool_timeout', '30');
      }
      const existingTimeout = Number(parsed.searchParams.get('connect_timeout'));
      if (!parsed.searchParams.has('connect_timeout') || Number.isNaN(existingTimeout) || existingTimeout > 15) {
        parsed.searchParams.set('connect_timeout', '15');
      }
    } else {
      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', '5');
      }
      if (!parsed.searchParams.has('connect_timeout')) {
        parsed.searchParams.set('connect_timeout', '15');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private connected = false;
  private destroyed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectInFlight = false;

  constructor() {
    try {
      dns.setDefaultResultOrder('ipv4first');
    } catch {
      // Ignore on runtimes where dns.setDefaultResultOrder is unavailable
    }
    const safeUrl = buildSafeDatabaseUrl(process.env.DATABASE_URL);
    super(safeUrl ? { datasources: { db: { url: safeUrl } } } : undefined);
  }

  isDatabaseConnected(): boolean {
    return this.connected;
  }

  private scheduleBackgroundReconnect(): void {
    if (this.destroyed || this.reconnectTimer || process.env.SKIP_DB_CONNECT === 'true') {
      return;
    }

    this.reconnectTimer = setInterval(() => {
      if (this.destroyed || this.connected || this.reconnectInFlight) {
        return;
      }
      this.reconnectInFlight = true;
      this.$connect()
        .then(() => {
          this.connected = true;
          if (this.reconnectTimer) {
            clearInterval(this.reconnectTimer);
            this.reconnectTimer = null;
          }
          this.logger.log('Database connection restored.');
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(
            `Background database reconnect pending (${message.split('\n').pop()?.trim() ?? message}). Retrying...`,
          );
        })
        .finally(() => {
          this.reconnectInFlight = false;
        });
    }, 5000);

    // Prevent the reconnect timer from blocking graceful shutdown or Jest worker exit
    this.reconnectTimer.unref();
  }

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_DB_CONNECT === 'true') {
      this.connected = true;
      return;
    }

    const maxAttempts = 2;
    const retryDelayMs = 1500;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.$connect();
        this.connected = true;
        if (attempt > 1) {
          this.logger.log(`Connected to database on attempt ${attempt}/${maxAttempts}`);
        }
        return;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (attempt < maxAttempts && isTransientDbConnectionError(error)) {
          this.logger.warn(
            `Database connection attempt ${attempt}/${maxAttempts} failed (${message.split('\n').pop()?.trim() ?? message}). Retrying in ${retryDelayMs}ms...`,
          );
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
          continue;
        }

        if (isTransientDbConnectionError(error)) {
          this.connected = false;
          this.logger.warn(
            `Database temporarily unreachable at startup (${message.split('\n').pop()?.trim() ?? message}). Server will stay up and reconnect automatically in the background.`,
          );
          this.scheduleBackgroundReconnect();
          return;
        }

        this.logger.error('Fatal database configuration/initialization error.', error instanceof Error ? error.stack : message);
        throw error;
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (process.env.SKIP_DB_CONNECT === 'true') {
      return;
    }
    await this.$disconnect();
  }
}
