/**
 * Local sign-in for the MES (no Google / Firebase / internet needed).
 *
 * - Accounts live in the `mes_accounts` table of the MES's own PostgreSQL database.
 * - Passwords are stored only as scrypt hashes (Node's built-in crypto).
 * - Signing in creates a random session token. The browser keeps the token; the
 *   database keeps only its SHA-256 hash, so a copy of the database can't be used to log in.
 * - All accounts work in ONE shared plant workspace (PLANT_ID). Each person's role
 *   decides what they may do; every change is still recorded under their own name.
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { and, asc, eq, gt, lt, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mesAccounts, mesSessions, users } from '../db/schema.ts';
import type { UserRole } from '../types.ts';

const scrypt = promisify(crypto.scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions
) => Promise<Buffer>;

/** The single shared plant workspace that all accounts work in. */
export const PLANT_ID = 'plant-main';

export const ROLES: UserRole[] = ['operator', 'supervisor', 'qc', 'manager', 'admin'];
export const ROLE_LABELS: Record<UserRole, string> = {
  operator: 'Operator',
  supervisor: 'Supervisor',
  qc: 'QC Inspector',
  manager: 'Manager',
  admin: 'Admin',
};

const SESSION_HOURS = Math.max(1, Number(process.env.MES_SESSION_HOURS) || 12);
const MIN_PASSWORD_LENGTH = 8;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 5;

export class AuthError extends Error {
  constructor(
    message: string,
    public statusCode = 400
  ) {
    super(message);
  }
}

export interface PublicAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
}

type AccountRow = typeof mesAccounts.$inferSelect;

function toPublic(a: AccountRow): PublicAccount {
  return {
    id: a.id,
    username: a.username,
    displayName: a.displayName,
    role: normalizeRole(a.role),
    active: a.active,
    mustChangePassword: a.mustChangePassword,
    lastLoginAt: a.lastLoginAt ? new Date(a.lastLoginAt).toISOString() : null,
    createdAt: a.createdAt ? new Date(a.createdAt).toISOString() : null,
  };
}

export function normalizeRole(role: unknown): UserRole {
  return typeof role === 'string' && ROLES.includes(role as UserRole) ? (role as UserRole) : 'operator';
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function checkPasswordRules(password: unknown): string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AuthError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password.length > 128) throw new AuthError('Password is too long (128 characters max).');
  return password;
}

function checkUsername(username: unknown): string {
  const u = String(username ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) {
    throw new AuthError('Username must be 3–32 characters: letters, numbers, dot, dash or underscore.');
  }
  return u;
}

function checkDisplayName(name: unknown): string {
  const n = String(name ?? '').trim();
  if (n.length < 2 || n.length > 80) throw new AuthError('Full name must be 2–80 characters.');
  return n;
}

function makeId(): string {
  return `usr-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

// ---------------------------------------------------------------------------
// Failed-login lockout (in memory; resets when the MES restarts)
// ---------------------------------------------------------------------------
const failures = new Map<string, { count: number; lockedUntil: number }>();

function assertNotLocked(username: string) {
  const f = failures.get(username);
  if (f && f.lockedUntil > Date.now()) {
    const mins = Math.ceil((f.lockedUntil - Date.now()) / 60000);
    throw new AuthError(`Too many wrong passwords. Try again in ${mins} minute(s).`, 429);
  }
}

function recordFailure(username: string) {
  const f = failures.get(username) ?? { count: 0, lockedUntil: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILED_ATTEMPTS) {
    f.lockedUntil = Date.now() + LOCKOUT_MINUTES * 60000;
    f.count = 0;
  }
  failures.set(username, f);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------
export async function login(usernameRaw: unknown, password: unknown) {
  const username = String(usernameRaw ?? '').trim().toLowerCase();
  if (!username || typeof password !== 'string' || !password) {
    throw new AuthError('Enter your username and password.');
  }
  assertNotLocked(username);

  const [account] = await db.select().from(mesAccounts).where(eq(mesAccounts.username, username));
  // Same message whether the username or the password is wrong.
  const ok = account ? await verifyPassword(password, account.passwordHash) : false;
  if (!account || !ok) {
    recordFailure(username);
    throw new AuthError('Wrong username or password.', 401);
  }
  if (!account.active) {
    throw new AuthError('This account is disabled. Ask an Admin to enable it.', 403);
  }
  failures.delete(username);

  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  await db.delete(mesSessions).where(lt(mesSessions.expiresAt, now)); // tidy up old sessions
  await db.insert(mesSessions).values({
    tokenHash: sha256(token),
    accountId: account.id,
    expiresAt: new Date(now.getTime() + SESSION_HOURS * 3600_000),
  });
  const [updated] = await db
    .update(mesAccounts)
    .set({ lastLoginAt: now })
    .where(eq(mesAccounts.id, account.id))
    .returning();
  return { token, account: toPublic(updated ?? account) };
}

/** Returns the signed-in account for a token, or null if the token is unknown, expired or disabled. */
export async function accountForToken(token: string): Promise<PublicAccount | null> {
  if (!token) return null;
  const [row] = await db
    .select({ account: mesAccounts })
    .from(mesSessions)
    .innerJoin(mesAccounts, eq(mesAccounts.id, mesSessions.accountId))
    .where(and(eq(mesSessions.tokenHash, sha256(token)), gt(mesSessions.expiresAt, new Date())));
  if (!row || !row.account.active) return null;
  return toPublic(row.account);
}

export async function logout(token: string): Promise<void> {
  if (token) await db.delete(mesSessions).where(eq(mesSessions.tokenHash, sha256(token)));
}

export async function changeOwnPassword(accountId: string, currentPassword: unknown, newPassword: unknown) {
  const next = checkPasswordRules(newPassword);
  const [account] = await db.select().from(mesAccounts).where(eq(mesAccounts.id, accountId));
  if (!account) throw new AuthError('Account not found.', 404);
  if (typeof currentPassword !== 'string' || !(await verifyPassword(currentPassword, account.passwordHash))) {
    throw new AuthError('Your current password is wrong.', 400);
  }
  if (await verifyPassword(next, account.passwordHash)) {
    throw new AuthError('The new password must be different from the current one.');
  }
  const [updated] = await db
    .update(mesAccounts)
    .set({ passwordHash: await hashPassword(next), mustChangePassword: false, updatedAt: new Date() })
    .where(eq(mesAccounts.id, accountId))
    .returning();
  return toPublic(updated);
}

// ---------------------------------------------------------------------------
// Account management (Admin only — checked in server.ts)
// ---------------------------------------------------------------------------
export async function listAccounts(): Promise<PublicAccount[]> {
  const rows = await db.select().from(mesAccounts).orderBy(asc(mesAccounts.username));
  return rows.map(toPublic);
}

export async function createAccount(input: {
  username: unknown;
  displayName: unknown;
  role: unknown;
  password: unknown;
}): Promise<PublicAccount> {
  const username = checkUsername(input.username);
  const displayName = checkDisplayName(input.displayName);
  const password = checkPasswordRules(input.password);
  const [exists] = await db.select({ id: mesAccounts.id }).from(mesAccounts).where(eq(mesAccounts.username, username));
  if (exists) throw new AuthError(`Username "${username}" is already taken.`, 409);
  const [created] = await db
    .insert(mesAccounts)
    .values({
      id: makeId(),
      username,
      displayName,
      role: normalizeRole(input.role),
      passwordHash: await hashPassword(password),
      mustChangePassword: true, // they choose their own password at first sign-in
    })
    .returning();
  return toPublic(created);
}

async function otherActiveAdmins(exceptId: string): Promise<number> {
  const rows = await db
    .select({ id: mesAccounts.id })
    .from(mesAccounts)
    .where(and(eq(mesAccounts.role, 'admin'), eq(mesAccounts.active, true), ne(mesAccounts.id, exceptId)));
  return rows.length;
}

export async function updateAccount(
  actorId: string,
  id: string,
  input: { displayName?: unknown; role?: unknown; active?: unknown }
): Promise<PublicAccount> {
  const [account] = await db.select().from(mesAccounts).where(eq(mesAccounts.id, id));
  if (!account) throw new AuthError('Account not found.', 404);

  const patch: Partial<AccountRow> = { updatedAt: new Date() };
  if (input.displayName !== undefined) patch.displayName = checkDisplayName(input.displayName);
  if (input.role !== undefined) patch.role = normalizeRole(input.role);
  if (input.active !== undefined) patch.active = Boolean(input.active);

  const losesAdmin =
    account.role === 'admin' &&
    account.active &&
    ((patch.role !== undefined && patch.role !== 'admin') || patch.active === false);
  if (losesAdmin && (await otherActiveAdmins(id)) === 0) {
    throw new AuthError('There must always be at least one active Admin. Make someone else an Admin first.');
  }
  if (id === actorId && patch.active === false) {
    throw new AuthError('You cannot disable your own account.');
  }

  const [updated] = await db.update(mesAccounts).set(patch).where(eq(mesAccounts.id, id)).returning();
  if (patch.active === false) await db.delete(mesSessions).where(eq(mesSessions.accountId, id)); // sign them out
  return toPublic(updated);
}

export async function resetPassword(id: string, newPassword: unknown): Promise<PublicAccount> {
  const password = checkPasswordRules(newPassword);
  const [updated] = await db
    .update(mesAccounts)
    .set({ passwordHash: await hashPassword(password), mustChangePassword: true, updatedAt: new Date() })
    .where(eq(mesAccounts.id, id))
    .returning();
  if (!updated) throw new AuthError('Account not found.', 404);
  await db.delete(mesSessions).where(eq(mesSessions.accountId, id)); // old sessions stop working
  failures.delete(updated.username);
  return toPublic(updated);
}

// ---------------------------------------------------------------------------
// First start
// ---------------------------------------------------------------------------
/**
 * Makes sure the shared plant workspace exists, and creates the first Admin
 * account if there are no accounts yet. Its password is printed once in the console.
 */
export async function ensurePlantAndFirstAdmin(): Promise<void> {
  await db
    .insert(users)
    .values({
      uid: PLANT_ID,
      email: 'plant@mes.local',
      displayName: 'Plant',
      role: 'admin',
      plantName: 'Manufacturing Processing Facility · Plant 01',
    })
    .onConflictDoNothing();

  const [anyAccount] = await db.select({ id: mesAccounts.id }).from(mesAccounts).limit(1);
  if (anyAccount) return;

  const fromEnv = (process.env.MES_FIRST_ADMIN_PASSWORD || '').trim();
  const password = fromEnv.length >= MIN_PASSWORD_LENGTH ? fromEnv : crypto.randomBytes(9).toString('base64url');
  await db.insert(mesAccounts).values({
    id: makeId(),
    username: 'admin',
    displayName: 'MES Administrator',
    role: 'admin',
    passwordHash: await hashPassword(password),
    mustChangePassword: true,
  });
  const line = '='.repeat(64);
  console.log(`\n${line}\n  FIRST START: an Admin account was created.\n`);
  console.log(`    Username: admin`);
  console.log(fromEnv ? '    Password: (the MES_FIRST_ADMIN_PASSWORD in .env)' : `    Password: ${password}`);
  console.log(`\n  Sign in with it now. You will be asked to choose a new password.\n${line}\n`);
}
