import { validatePasswordPolicy } from './password-policy.ts';

export const RECOVERY_STORAGE_KEY = 'clarithmia.auth.recovery.v1';
export type AuthSession = {
  access_token: string;
  user: { id: string; email?: string; user_metadata?: Record<string, unknown> };
};
type Failure = { message?: string } | null;
export type AuthAdapter = {
  getSession: () => Promise<{ data: { session: AuthSession | null }; error: Failure }>;
  getUser: (token: string) => Promise<{ data: { user: { id: string } | null }; error: Failure }>;
  updateUser: (attributes: { password: string }) => Promise<{ data: { user: { id: string } | null }; error: Failure }>;
  signOut: () => Promise<{ error: Failure }>;
  onAuthStateChange: (callback: (event: string, session: AuthSession | null) => void) => {
    data: { subscription: { unsubscribe: () => void } };
  };
};
export type RecoveryError = 'invalidLink' | 'sessionError' | 'updateError' | 'signOutError';
export type AuthSnapshot = {
  status: 'checking' | 'anonymous' | 'authenticated' | 'recovery' | 'blocked' | 'updating' | 'exiting';
  session: AuthSession | null;
  error: RecoveryError | null;
  returnToSignIn: boolean;
  passwordUpdated: boolean;
  working: boolean;
};
type RecoveryRecord = { version: 1; userId: string; sessionId: string; phase: 'pending' | 'updating' | 'exiting' };
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readAuthCallback(location: Pick<Location, 'hash' | 'search'>) {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(location.search);
  return {
    recovery: hash.get('type') === 'recovery' || query.get('type') === 'recovery',
    invalid: Boolean(hash.get('error') || query.get('error') || hash.get('error_code') || query.get('error_code') ||
      hash.get('error_description') || query.get('error_description')),
  };
}

// This is the same gate used by App before rendering ANY protected view.
export function canAccessProtected(snapshot: AuthSnapshot): boolean {
  return snapshot.status === 'authenticated' && snapshot.session !== null;
}

function sessionClaims(session: AuthSession) {
  try {
    const part = session.access_token.split('.')[1];
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as {
      sub?: string; session_id?: string; amr?: { method?: string }[];
    };
    if (claims.sub !== session.user.id || typeof claims.session_id !== 'string' || !claims.session_id) return null;
    return { id: claims.session_id, recovery: claims.amr?.some((item) => item.method === 'recovery') === true };
  } catch {
    return null;
  }
}

export class AuthRecoveryController {
  private snapshot: AuthSnapshot = { status: 'checking', session: null, error: null, returnToSignIn: false, passwordUpdated: false, working: false };
  private listeners = new Set<() => void>();
  private record: RecoveryRecord | null = null;
  private storageFailed = false;
  private revision = 0;
  private busy = false;
  private current: AuthSession | null = null;
  private started = false;
  private auth!: AuthAdapter;
  private recoveryEventSession: string | null = null;
  private sessionArrivedDuringExit = false;
  private intent: boolean;
  private invalid: boolean;
  private storage: StoragePort;

  constructor(storage: StoragePort, callback = { recovery: false, invalid: false }) {
    this.storage = storage;
    this.intent = callback.recovery;
    this.invalid = callback.invalid;
    try {
      this.record = this.readRecord();
      // An interrupted update has an unknown server outcome: only logout is safe.
      if (this.record?.phase === 'updating') this.record.phase = 'exiting';
      // Persist an unbound blocking hint before the SDK can consume the URL.
      if (this.intent && !this.record) this.save({ version: 1, userId: '', sessionId: '', phase: 'pending' });
    } catch {
      this.storageFailed = true;
    }
  }

  getSnapshot = (): AuthSnapshot => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(patch: Partial<AuthSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, working: this.busy };
    this.listeners.forEach((listener) => listener());
  }
  private readRecord(): RecoveryRecord | null {
    const raw = this.storage.getItem(RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as RecoveryRecord;
    if (value.version !== 1 || typeof value.userId !== 'string' || typeof value.sessionId !== 'string' ||
      !['pending', 'updating', 'exiting'].includes(value.phase)) throw new Error('Invalid recovery record');
    return value;
  }
  private save(record: RecoveryRecord) {
    this.record = record;
    try { this.storage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(record)); }
    catch { this.storageFailed = true; }
  }
  start(auth: AuthAdapter) {
    if (this.started) return;
    this.started = true;
    this.auth = auth;
    auth.onAuthStateChange((event, session) => this.receive(event, session));
    const revision = this.revision;
    void auth.getSession().then(({ data, error }) => {
      if (revision !== this.revision) return;
      if (error) this.block('sessionError');
      else this.receive('RESTORED_SESSION', data.session);
    }).catch(() => { if (revision === this.revision) this.block('sessionError'); });
  }
  private block(error: RecoveryError) {
    this.publish({ status: 'blocked', session: null, error });
  }
  receive(event: string, session: AuthSession | null) {
    const revision = ++this.revision;
    this.current = session;
    if (this.busy && this.snapshot.status === 'exiting' && session) this.sessionArrivedDuringExit = true;
    if (event === 'PASSWORD_RECOVERY' && session) {
      this.invalid = false;
      this.intent = true;
      this.recoveryEventSession = sessionClaims(session)?.id ?? null;
      this.save({ version: 1, userId: session.user.id, sessionId: this.recoveryEventSession ?? '', phase: 'pending' });
    }
    // Never let SDK events (including USER_UPDATED) complete our operation.
    if (this.busy) return;
    this.publish({ status: 'checking', session: null });
    // SDK callbacks must not await another auth call while holding its lock.
    setTimeout(() => { if (revision === this.revision) void this.verify(session, revision); }, 0);
  }
  private async verify(session: AuthSession | null, revision: number) {
    try {
      if (this.invalid) { this.block('invalidLink'); return; }
      if (this.storageFailed) { this.block('sessionError'); return; }
      if (!session) {
        if (this.record || this.intent) this.block('invalidLink');
        else this.publish({ status: 'anonymous', session: null, error: null });
        return;
      }
      const { data, error } = await this.auth.getUser(session.access_token);
      if (revision !== this.revision || this.busy) return;
      if (error || data.user?.id !== session.user.id) { this.block('sessionError'); return; }
      // Decode only AFTER this exact token has been accepted by Auth's /user endpoint.
      const claims = sessionClaims(session);
      if (!claims) { this.block('sessionError'); return; }
      if (claims.recovery && !this.record) {
        this.save({ version: 1, userId: data.user.id, sessionId: claims.id, phase: 'pending' });
      }
      if (this.record || this.intent) {
        const bound = this.record?.userId === data.user.id && this.record.sessionId === claims.id;
        const origin = claims.recovery || this.recoveryEventSession === claims.id;
        // A URL hint alone cannot turn an ordinary login into recovery.
        if (!bound && origin) this.save({ version: 1, userId: data.user.id, sessionId: claims.id, phase: 'pending' });
        if ((!bound && !origin) || this.storageFailed) { this.block('sessionError'); return; }
        this.publish({ status: this.record?.phase === 'pending' ? 'recovery' : 'exiting', session, error: null });
      } else {
        this.publish({ status: 'authenticated', session, error: null, returnToSignIn: false, passwordUpdated: false });
      }
    } catch { if (revision === this.revision) this.block('sessionError'); }
  }
  // A deletion in another tab is NOT proof of updateUser or logout success.
  syncStorage = () => {
    try {
      const record = this.readRecord();
      if (record) this.record = record;
    } catch { this.storageFailed = true; }
    this.receive('STORAGE_CHANGED', this.current);
  };

  async updatePassword(password: string): Promise<boolean> {
    if (this.busy || this.snapshot.status !== 'recovery' || !this.record || !validatePasswordPolicy(password).valid) return false;
    this.busy = true;
    ++this.revision;
    const session = this.current;
    const id = session && sessionClaims(session)?.id;
    this.save({ ...this.record, phase: 'updating' });
    this.publish({ status: 'updating', error: null });
    let updateAttempted = false;
    try {
      if (!session || !id || this.storageFailed) throw new Error('Session unavailable');
      const verified = await this.auth.getUser(session.access_token);
      if (verified.error || verified.data.user?.id !== this.record.userId ||
        !this.current || sessionClaims(this.current)?.id !== id) throw new Error('Session changed');
      // From this point onward, an error/exception has an unknown server outcome.
      updateAttempted = true;
      const result = await this.auth.updateUser({ password });
      if (result.error || result.data.user?.id !== this.record.userId ||
        !this.current || sessionClaims(this.current)?.id !== id) throw new Error('Update not confirmed');
      this.save({ ...this.record, phase: 'exiting' });
      this.publish({ status: 'exiting', passwordUpdated: true });
      return await this.finishSignOut();
    } catch {
      if (updateAttempted) {
        // The password may already have changed remotely. Never reopen recovery
        // or claim success; keep the protected gate closed until logout is confirmed.
        this.save({ ...this.record!, phase: 'exiting' });
        this.publish({ status: 'exiting', passwordUpdated: false, error: 'updateError' });
      } else {
        // Failures before sending the password are safe to retry in recovery.
        this.save({ ...this.record!, phase: 'pending' });
        this.publish({ status: this.current && sessionClaims(this.current)?.id === id ? 'recovery' : 'blocked', error: 'updateError' });
      }
      return false;
    } finally { this.busy = false; this.publish({}); }
  }

  async signOut(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    ++this.revision;
    const claims = this.current && sessionClaims(this.current);
    this.save({ version: 1, userId: this.current?.user.id ?? '', sessionId: claims?.id ?? '', phase: 'exiting' });
    try { return await this.finishSignOut(); }
    finally { this.busy = false; this.publish({}); }
  }
  private async finishSignOut(): Promise<boolean> {
    this.sessionArrivedDuringExit = false;
    this.publish({ status: 'exiting', error: null, session: null });
    try {
      const result = await this.auth.signOut();
      if (result.error) throw new Error('Sign out failed');
      const check = await this.auth.getSession();
      if (check.error || check.data.session || this.sessionArrivedDuringExit) throw new Error('Session remains');
      this.storage.removeItem(RECOVERY_STORAGE_KEY);
      this.storageFailed = false;
      this.record = null;
      this.intent = false;
      this.invalid = false;
      this.recoveryEventSession = null;
      this.current = null;
      ++this.revision;
      this.publish({ status: 'anonymous', session: null, error: null, returnToSignIn: true });
      return true;
    } catch {
      this.publish({ status: 'exiting', session: null, error: 'signOutError' });
      return false;
    }
  }
}
