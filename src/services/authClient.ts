/**
 * Browser side of the local MES sign-in (replaces Firebase).
 * The session token is kept in this browser's localStorage until sign-out or expiry.
 */
import type { UserRole } from '../types';

export interface SessionUser {
  uid: string; // shared plant workspace
  accountId: string;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
}

export interface MesAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
}

const TOKEN_KEY = 'kettler-mes.session';
export const SIGNED_OUT_EVENT = 'kettler:signed-out';

export const ROLE_LABELS: Record<UserRole, string> = {
  operator: 'Operator',
  supervisor: 'Supervisor',
  qc: 'QC Inspector',
  manager: 'Manager',
  admin: 'Admin',
};

export function getSessionToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setSessionToken(token: string) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage blocked: the session lasts until the page is closed
  }
}

/** Forget the session and tell the app to show the sign-in screen. */
export function endSession() {
  setSessionToken('');
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT));
}

async function call<T>(path: string, init: RequestInit = {}, withToken = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const token = getSessionToken();
  if (withToken && token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new Error('Cannot reach the MES server. Check the network or ask IT if the server PC is on.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && withToken) endSession();
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function signIn(username: string, password: string): Promise<SessionUser> {
  const data = await call<{ token: string; user: SessionUser }>(
    '/api/auth/login',
    { method: 'POST', body: JSON.stringify({ username, password }) },
    false
  );
  setSessionToken(data.token);
  return data.user;
}

/** Who is signed in on this browser, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  if (!getSessionToken()) return null;
  try {
    return (await call<{ user: SessionUser }>('/api/auth/me')).user;
  } catch (error) {
    if (!getSessionToken()) return null; // the token was rejected
    throw error; // server not reachable: let the app show the error
  }
}

export async function signOut(): Promise<void> {
  try {
    await call('/api/auth/logout', { method: 'POST' });
  } catch {
    // signing out locally is enough
  }
  endSession();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<SessionUser> {
  const data = await call<{ user: SessionUser }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return data.user;
}

// --- Admin: user accounts ---------------------------------------------------

export async function listAccounts(): Promise<MesAccount[]> {
  return (await call<{ accounts: MesAccount[] }>('/api/accounts')).accounts;
}

export async function createAccount(input: {
  username: string;
  displayName: string;
  role: UserRole;
  password: string;
}): Promise<MesAccount> {
  return (await call<{ account: MesAccount }>('/api/accounts', { method: 'POST', body: JSON.stringify(input) }))
    .account;
}

export async function updateAccount(
  id: string,
  patch: { displayName?: string; role?: UserRole; active?: boolean }
): Promise<MesAccount> {
  return (
    await call<{ account: MesAccount }>(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
  ).account;
}

export async function resetAccountPassword(id: string, newPassword: string): Promise<MesAccount> {
  return (
    await call<{ account: MesAccount }>(`/api/accounts/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    })
  ).account;
}
