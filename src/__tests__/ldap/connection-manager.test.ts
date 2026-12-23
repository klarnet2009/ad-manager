import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const state = { clients: [] as Client[], bind: async () => {} };
  class Client {
    isConnected = false;
    bound = false;
    constructor() {
      state.clients.push(this);
    }
    async bind() {
      await state.bind();
      this.isConnected = true;
      this.bound = true;
    }
    unbinds = 0;
    async unbind() {
      this.unbinds++;
      this.isConnected = false;
    }
    /** The value that a read-then-write test finds on the server. */
    async search() {
      return { searchEntries: [{ dn: 'CN=x', flag: 'old' }] };
    }
    modify = vi.fn(async () => {});
    /** What ldapts does when an operation finds the socket closed: connect, but not bind. */
    reconnectWithoutBind() {
      this.isConnected = true;
      this.bound = false;
    }
  }
  return { state, Client };
});

vi.mock('ldapts', async (importOriginal) => ({ ...(await importOriginal<typeof import('ldapts')>()), Client: fake.Client }));
vi.mock('@/lib/ldap/client', () => ({
  getLDAPConfig: () => ({ url: 'ldaps://dc.example.test', bindDN: 'svc@example.test', bindPassword: 'x', maxRetries: 1 }),
}));

type FakeClient = InstanceType<typeof fake.Client>;

describe('LdapConnectionManager', () => {
  let manager: import('@/lib/ldap/connection-manager').LdapConnectionManager;
  const run = <T>(operation: (client: FakeClient) => Promise<T>, options?: import('@/lib/ldap/connection-manager').WithLdapOptions) =>
    manager.withLdap((client) => operation(client as unknown as FakeClient), options);

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv('LDAP_POOL_SIZE', '1');
    fake.state.clients = [];
    fake.state.bind = async () => {};
    manager = (await import('@/lib/ldap/connection-manager')).LdapConnectionManager.getInstance();
  });

  afterEach(async () => {
    await manager.disconnect();
    vi.unstubAllEnvs();
  });

  it('binds a new client when the connection was dropped between two calls', async () => {
    await run(async () => {});
    fake.state.clients[0].isConnected = false;

    const used = await run(async (client) => client);

    expect(used).toBe(fake.state.clients[1]);
    expect(used.bound).toBe(true);
  });

  it.each([
    ['a wrapped socket error', new Error('Socket error. read ECONNRESET')],
    ['a raw socket error', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })],
    // ldapts closes the shared socket when another request on it times out.
    ['a closed connection', new Error('Connection closed before message response was received. Message type: ModifyRequest (0x66)')],
  ])('never repeats a write after %s, says that its result is unknown, and does not reuse its client', async (_name, error) => {
    const write = vi.fn(async (client: FakeClient) => {
      client.reconnectWithoutBind();
      throw error;
    });

    await expect(run(write)).rejects.toMatchObject({
      message: expect.stringContaining('not known whether the change was made'),
      cause: error,
    });
    expect(write).toHaveBeenCalledTimes(1);

    const next = await run(async (client) => client);
    expect(next).toBe(fake.state.clients[1]);
    expect(next.bound).toBe(true);
  });

  it('keeps the error of a write that the server refused', async () => {
    const { BusyError } = await import('ldapts');
    const error = new BusyError();
    const write = vi.fn(async () => { throw error; });

    await expect(run(write)).rejects.toBe(error);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('repeats a write when no connection could be made at first', async () => {
    fake.state.bind = async () => {
      fake.state.bind = async () => {};
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    };
    const write = vi.fn(async () => 'done');

    await expect(run(write)).resolves.toBe('done');
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('keeps the client after an error that is about the data', async () => {
    const { NoSuchObjectError } = await import('ldapts');

    await expect(run(async () => { throw new NoSuchObjectError(); }, { idempotent: true })).rejects.toThrow();
    await run(async () => {});

    expect(fake.state.clients).toHaveLength(1);
  });

  it('closes the connection of a write that timed out, and says that its result is unknown', async () => {
    const { getSafeErrorMessage } = await import('@/lib/utils/error-handler');

    const error = await run(() => new Promise(() => {}), { totalDeadlineMs: 30 }).catch((e: unknown) => e);

    expect(getSafeErrorMessage(error, 'Save')).toContain('not known whether the change was made');
    expect(fake.state.clients[0].unbinds).toBe(1);
    expect(await run(async (client) => client)).toBe(fake.state.clients[1]);
  });

  it('says the same when the timer of ldapts fires first, but not for a read', async () => {
    const error = new Error('ModifyRequest: Operation timed out');
    const fail = async () => { throw error; };

    await expect(run(fail)).rejects.toThrow('not known whether the change was made');
    await expect(run(fail, { idempotent: true })).rejects.toBe(error);
  });

  it('never starts the write step of an operation that was given up', async () => {
    const { compareAndSetAttribute } = await import('@/lib/ldap/utils');
    let abandoned: Promise<void> | undefined;
    let answer = () => {};

    await expect(manager.withLdap((client, signal) => {
      const slow = client as unknown as FakeClient;
      const search = slow.search;
      slow.search = async () => {
        await new Promise<void>((resolve) => { answer = resolve; });
        return search();
      };
      abandoned = compareAndSetAttribute(client, 'CN=x', 'flag', () => 'new', [], signal);
      return abandoned;
    }, { totalDeadlineMs: 30 })).rejects.toThrow();
    answer();

    await expect(abandoned).rejects.toThrow('timed out');
    expect(fake.state.clients[0].modify).not.toHaveBeenCalled();
  });

  it('keeps a shared connection open for the other operation, and closes it after that', async () => {
    let finish = () => {};
    const peer = run(() => new Promise<void>((resolve) => { finish = resolve; }));
    await vi.waitFor(() => expect(fake.state.clients).toHaveLength(1));

    await expect(run(() => new Promise(() => {}), { totalDeadlineMs: 30 })).rejects.toThrow();
    expect(fake.state.clients[0].unbinds).toBe(0);

    finish();
    await peer;
    expect(fake.state.clients[0].unbinds).toBe(1);
  });

  it('does not close a connection that fails its health check while a write still uses it', async () => {
    const { BusyError } = await import('ldapts');
    let finish = () => {};
    const write = run(() => new Promise<void>((resolve) => { finish = resolve; }));
    await vi.waitFor(() => expect(manager.getDiagnosticInfo().inFlightCount).toBe(1));
    const [first] = fake.state.clients;
    first.search = async () => { throw new BusyError(); };
    const later = Date.now() + 60_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);

    try {
      expect(await run(async (client) => client)).toBe(fake.state.clients[1]);
    } finally {
      clock.mockRestore();
    }
    expect(first.unbinds).toBe(0);

    finish();
    await write;
    expect(first.unbinds).toBe(1);
    expect(fake.state.clients).toHaveLength(2);
  });

  it('closes a discarded pinned connection once, and keeps a good one', async () => {
    (await manager.acquirePinned()).release();
    expect(fake.state.clients[0].unbinds).toBe(0);

    (await manager.acquirePinned()).release(true);
    expect(fake.state.clients).toHaveLength(1);
    expect(fake.state.clients[0].unbinds).toBe(1);
  });

  it('counts the time to get a connection against the deadline', async () => {
    fake.state.bind = () => new Promise(() => {});
    const operation = vi.fn(async () => {});

    await expect(run(operation, { totalDeadlineMs: 50 })).rejects.toMatchObject({ name: 'TotalDeadlineExceededError' });
    expect(operation).not.toHaveBeenCalled();
  });
});
