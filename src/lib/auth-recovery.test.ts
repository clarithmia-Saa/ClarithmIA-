import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { AuthRecoveryController, canAccessProtected, readAuthCallback, RECOVERY_STORAGE_KEY } from './auth-recovery.ts';
import type { AuthAdapter, AuthSession } from './auth-recovery.ts';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
// Synthetic unsigned test payloads: getUser is mocked, no real credentials.
function session(id = 'session-a', method = 'password', userId = 'user-a'): AuthSession {
  return { access_token: `fixture.${btoa(JSON.stringify({ sub: userId, session_id: id, amr: [{ method }] }))}.fixture`, user: { id: userId } };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function fixture(initial: AuthSession | null = session(), store = storage(), callback = { recovery: false, invalid: false }) {
  const controller = new AuthRecoveryController(store, callback);
  let current = initial;
  let listener: (event: string, value: AuthSession | null) => void = () => {};
  let updates = 0;
  let exits = 0;
  const auth: AuthAdapter = {
    getSession: async () => ({ data: { session: current }, error: null }),
    getUser: async () => ({ data: { user: current?.user ?? null }, error: null }),
    updateUser: async () => {
      updates++;
      listener('USER_UPDATED', current);
      return { data: { user: current?.user ?? null }, error: null };
    },
    signOut: async () => { exits++; current = null; listener('SIGNED_OUT', null); return { error: null }; },
    onAuthStateChange: (fn) => { listener = fn; return { data: { subscription: { unsubscribe() {} } } }; },
  };
  return {
    controller, auth, store, start: () => controller.start(auth),
    emit: (event: string, value = current) => { current = value; listener(event, value); },
    counts: () => ({ updates, exits }),
  };
}
const settle = () => delay(15);
function blocked(f: ReturnType<typeof fixture>) {
  assert.equal(canAccessProtected(f.controller.getSnapshot()), false, 'the production dashboard gate must remain closed');
}
async function recovery() {
  const f = fixture(); f.start(); await settle();
  f.emit('PASSWORD_RECOVERY'); await settle();
  assert.equal(f.controller.getSnapshot().status, 'recovery'); blocked(f);
  return f;
}

test('normal remotely verified login is not recovery', async () => {
  const f = fixture(); f.start(); await settle();
  assert.equal(canAccessProtected(f.controller.getSnapshot()), true);
  assert.equal(f.store.getItem(RECOVERY_STORAGE_KEY), null);
});

for (const event of ['SIGNED_IN', 'INITIAL_SESSION', 'TOKEN_REFRESHED', 'USER_UPDATED']) {
  test(`${event} cannot release pending recovery`, async () => {
    const f = await recovery(); f.emit(event); blocked(f); await settle(); blocked(f);
    assert.equal(f.controller.getSnapshot().status, 'recovery');
  });
}

test('recovery survives reload after the URL was consumed', async () => {
  const first = await recovery();
  const second = fixture(session(), first.store); second.start(); blocked(second); await settle(); blocked(second);
  assert.equal(second.controller.getSnapshot().status, 'recovery');
});

test('server-accepted recovery AMR restores the block even without a local marker', async () => {
  const f = fixture(session('session-a', 'recovery')); f.start(); await settle(); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'recovery');
});

test('a recovery URL hint cannot classify ordinary login as confirmed recovery', async () => {
  const f = fixture(session(), storage(), { recovery: true, invalid: false }); f.start(); await settle(); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'blocked');
});

test('a marker belonging to another session does not authorize a recovery form', async () => {
  const first = await recovery(); const next = fixture(session('session-b'), first.store);
  next.start(); await settle(); blocked(next); assert.equal(next.controller.getSnapshot().status, 'blocked');
});

test('stale getSession cannot overwrite PASSWORD_RECOVERY', async () => {
  const f = fixture(); const stale = deferred<Awaited<ReturnType<AuthAdapter['getSession']>>>();
  f.auth.getSession = () => stale.promise;
  f.start(); f.emit('PASSWORD_RECOVERY'); await settle(); blocked(f);
  stale.resolve({ data: { session: session('old-session') }, error: null }); await settle();
  assert.equal(f.controller.getSnapshot().session?.access_token, session().access_token); blocked(f);
});

test('stale remote verification cannot overwrite a newer logout', async () => {
  const f = fixture(); const pending = deferred<Awaited<ReturnType<AuthAdapter['getUser']>>>();
  f.auth.getUser = () => pending.promise;
  f.start(); await settle(); f.emit('SIGNED_OUT', null); await settle();
  pending.resolve({ data: { user: { id: 'user-a' } }, error: null }); await settle(); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'anonymous');
});

for (const callback of [
  { hash: '#error_code=otp_expired', search: '' },
  { hash: '', search: '?error=access_denied&error_description=invalid' },
  { hash: '#error_description=already_used', search: '' },
]) {
  test(`invalid, expired or reused callback remains blocked: ${callback.hash || callback.search}`, async () => {
    const f = fixture(session(), storage(), readAuthCallback(callback)); f.start(); await settle(); blocked(f);
    assert.equal(f.controller.getSnapshot().error, 'invalidLink');
  });
}

test('invalid recovery token cannot use an unrelated existing session', async () => {
  const f = fixture(session(), storage(), { recovery: true, invalid: false });
  f.auth.getUser = async () => ({ data: { user: null }, error: { message: 'rejected' } });
  f.start(); f.emit('PASSWORD_RECOVERY'); await settle(); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'blocked');
});

test('updateUser error with unknown server outcome remains in exiting state', async () => {
  const f = await recovery();
  f.auth.updateUser = async () => ({ data: { user: null }, error: { message: 'rejected' } });
  assert.equal(await f.controller.updatePassword('Abcdefghijkl1!'), false); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'exiting');
  assert.equal(f.controller.getSnapshot().passwordUpdated, false);
  assert.equal(f.controller.getSnapshot().error, 'updateError');
  assert.ok(f.store.getItem(RECOVERY_STORAGE_KEY)); assert.equal(f.counts().exits, 0);
  const reload = fixture(session(), f.store); reload.start(); await settle(); blocked(reload);
  assert.equal(reload.controller.getSnapshot().status, 'exiting');
  assert.equal(reload.controller.getSnapshot().passwordUpdated, false);
});

test('network loss after update request keeps recovery blocked until confirmed logout', async () => {
  const f = await recovery(); f.auth.updateUser = async () => { throw new TypeError('offline'); };
  assert.equal(await f.controller.updatePassword('Abcdefghijkl1!'), false); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'exiting');
  assert.equal(f.controller.getSnapshot().passwordUpdated, false);
  assert.ok(f.store.getItem(RECOVERY_STORAGE_KEY));
  assert.equal(await f.controller.signOut(), true); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'anonymous');
});

test('successful update requires confirmed logout and a new login; USER_UPDATED is not sufficient', async () => {
  const f = await recovery(); const exit = deferred<{ error: null }>();
  f.auth.signOut = () => exit.promise;
  const operation = f.controller.updatePassword('Abcdefghijkl1!'); await settle(); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'exiting');
  assert.equal(f.controller.getSnapshot().passwordUpdated, true);
  f.emit('SIGNED_OUT', null); exit.resolve({ error: null });
  assert.equal(await operation, true); blocked(f);
  assert.equal(f.controller.getSnapshot().status, 'anonymous');
  assert.equal(f.controller.getSnapshot().returnToSignIn, true);
  assert.equal(f.store.getItem(RECOVERY_STORAGE_KEY), null);
  f.emit('SIGNED_IN', session('new-login')); await settle();
  assert.equal(canAccessProtected(f.controller.getSnapshot()), true);
});

test('logout failure after update remains blocked across reload and allows retry', async () => {
  const f = await recovery(); f.auth.signOut = async () => ({ error: { message: 'offline' } });
  assert.equal(await f.controller.updatePassword('Abcdefghijkl1!'), false); blocked(f);
  assert.equal(f.controller.getSnapshot().error, 'signOutError');
  const reload = fixture(session(), f.store); reload.start(); await settle(); blocked(reload);
  assert.equal(reload.controller.getSnapshot().status, 'exiting');
  assert.equal(reload.controller.getSnapshot().working, false);
  assert.equal(await reload.controller.signOut(), true); blocked(reload);
});

test('interrupted update reload requires logout, not a claimed successful password change', async () => {
  const f = await recovery(); const update = deferred<Awaited<ReturnType<AuthAdapter['updateUser']>>>();
  f.auth.updateUser = () => update.promise;
  const operation = f.controller.updatePassword('Abcdefghijkl1!'); await settle();
  const reload = fixture(session(), f.store); reload.start(); await settle(); blocked(reload);
  assert.equal(reload.controller.getSnapshot().status, 'exiting');
  assert.equal(reload.controller.getSnapshot().passwordUpdated, false);
  update.resolve({ data: { user: null }, error: { message: 'failed' } }); await operation;
});

test('update, duplicate submission and cancel are serialized', async () => {
  const f = await recovery(); const pending = deferred<Awaited<ReturnType<AuthAdapter['updateUser']>>>();
  f.auth.updateUser = () => pending.promise;
  const operation = f.controller.updatePassword('Abcdefghijkl1!');
  assert.equal(await f.controller.updatePassword('Abcdefghijkl1!'), false);
  assert.equal(await f.controller.signOut(), false); blocked(f);
  pending.resolve({ data: { user: null }, error: { message: 'failed' } }); await operation; blocked(f);
});

test('external logout during update invalidates a late success', async () => {
  const f = await recovery(); const pending = deferred<Awaited<ReturnType<AuthAdapter['updateUser']>>>();
  f.auth.updateUser = () => pending.promise;
  const operation = f.controller.updatePassword('Abcdefghijkl1!'); await settle(); f.emit('SIGNED_OUT', null);
  pending.resolve({ data: { user: { id: 'user-a' } }, error: null });
  assert.equal(await operation, false); blocked(f);
  assert.equal(f.controller.getSnapshot().passwordUpdated, false);
});

test('a new sign in during logout cannot release the gate', async () => {
  const f = await recovery();
  f.auth.signOut = async () => { f.emit('SIGNED_IN', session('new-session')); return { error: null }; };
  assert.equal(await f.controller.signOut(), false); blocked(f);
});

test('logout success with a remaining session is rejected', async () => {
  const f = await recovery(); f.auth.signOut = async () => ({ error: null });
  assert.equal(await f.controller.signOut(), false); blocked(f);
  assert.equal(f.controller.getSnapshot().error, 'signOutError');
});

test('deleting the marker does not complete recovery in an open tab', async () => {
  const f = await recovery(); f.store.removeItem(RECOVERY_STORAGE_KEY); f.controller.syncStorage();
  await settle(); blocked(f); assert.equal(f.controller.getSnapshot().status, 'recovery');
});

test('another tab beginning recovery closes a normal session gate', async () => {
  const f = fixture(); f.start(); await settle();
  const other = fixture(session(), f.store); other.start(); await settle(); other.emit('PASSWORD_RECOVERY'); await settle();
  f.controller.syncStorage(); blocked(f); await settle(); blocked(f);
});

test('unavailable or corrupt storage fails closed', async () => {
  for (const corrupt of [false, true]) {
    const store = storage();
    if (corrupt) store.setItem(RECOVERY_STORAGE_KEY, '{invalid');
    else store.getItem = () => { throw new Error('disabled'); };
    const f = fixture(session(), store); f.start(); await settle(); blocked(f);
    assert.equal(f.controller.getSnapshot().status, 'blocked');
  }
});

test('start is idempotent for StrictMode consumers', async () => {
  const f = fixture(); let subscriptions = 0;
  const subscribe = f.auth.onAuthStateChange;
  f.auth.onAuthStateChange = (fn) => { subscriptions++; return subscribe(fn); };
  f.start(); f.start(); await settle(); assert.equal(subscriptions, 1);
});

test('weak password is rejected by the controller before reaching Auth', async () => {
  const f = await recovery(); assert.equal(await f.controller.updatePassword('weak'), false);
  assert.equal(f.counts().updates, 0); blocked(f);
});
