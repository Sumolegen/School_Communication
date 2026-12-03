import { isTransientDbConnectionError, PrismaService } from '@config/prisma.service';

describe('PrismaService Connection Resilience', () => {
  it('recognizes both PrismaClientKnownRequestError.code and PrismaClientInitializationError.errorCode', () => {
    expect(isTransientDbConnectionError({ errorCode: 'P1001', message: 'fail' })).toBe(true);
    expect(isTransientDbConnectionError({ code: 'P2024', message: 'pool timeout' })).toBe(true);
    expect(
      isTransientDbConnectionError({
        message: "Can't reach database server at `aws-1-ap-southeast-1.pooler.supabase.com:6543`",
      }),
    ).toBe(true);
    expect(isTransientDbConnectionError({ errorCode: 'P1000', message: 'Authentication failed' })).toBe(false);
  });

  it('does not throw or crash startup when database is transiently unreachable (P1001)', async () => {
    const prevSkip = process.env.SKIP_DB_CONNECT;
    delete process.env.SKIP_DB_CONNECT;
    const service = new PrismaService();

    const connectError = Object.assign(
      new Error("Can't reach database server at `aws-1-ap-southeast-1.pooler.supabase.com:6543`"),
      { errorCode: 'P1001' },
    );
    jest.spyOn(service, '$connect').mockRejectedValue(connectError);
    jest.spyOn(service, '$disconnect').mockResolvedValue(undefined);

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(service.isDatabaseConnected()).toBe(false);

    await service.onModuleDestroy();
    jest.restoreAllMocks();
    if (prevSkip !== undefined) process.env.SKIP_DB_CONNECT = prevSkip;
  });

  it('rethrows non-transient configuration/authentication errors loudly', async () => {
    const prevSkip = process.env.SKIP_DB_CONNECT;
    delete process.env.SKIP_DB_CONNECT;
    const service = new PrismaService();

    const authError = Object.assign(new Error('Authentication failed against database server'), {
      errorCode: 'P1000',
    });
    jest.spyOn(service, '$connect').mockRejectedValue(authError);
    jest.spyOn(service, '$disconnect').mockResolvedValue(undefined);

    await expect(service.onModuleInit()).rejects.toThrow('Authentication failed against database server');

    await service.onModuleDestroy();
    jest.restoreAllMocks();
    if (prevSkip !== undefined) process.env.SKIP_DB_CONNECT = prevSkip;
  });
});
