import type { Request, Response, NextFunction } from 'express';
import { accountForToken, PLANT_ID, type PublicAccount } from '../services/localAuth.ts';
import type { UserRole } from '../types.ts';

/**
 * The signed-in person. `uid` is the shared plant workspace (so every existing
 * route keeps working on the same plant data); `accountId` is the person.
 */
export interface SignedInUser {
  uid: string;
  accountId: string;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
}

export interface AuthRequest extends Request {
  user?: SignedInUser;
  sessionToken?: string;
}

export function bearerToken(req: Request): string {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

export function toSignedInUser(a: PublicAccount): SignedInUser {
  return {
    uid: PLANT_ID,
    accountId: a.id,
    username: a.username,
    name: a.displayName,
    email: `${a.username}@mes.local`,
    role: a.role,
    mustChangePassword: a.mustChangePassword,
  };
}

async function authenticate(req: AuthRequest, res: Response): Promise<boolean> {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Please sign in.' });
    return false;
  }
  try {
    const account = await accountForToken(token);
    if (!account) {
      res.status(401).json({ error: 'Your session has ended. Please sign in again.' });
      return false;
    }
    req.user = toSignedInUser(account);
    req.sessionToken = token;
    return true;
  } catch (error) {
    console.error('Session check failed:', error);
    res.status(500).json({ error: 'Could not check your sign-in. Is the database running?' });
    return false;
  }
}

/** Signed in, and has already replaced any temporary password. Used by all MES data routes. */
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!(await authenticate(req, res))) return;
  if (req.user!.mustChangePassword) {
    return res.status(403).json({ error: 'Please choose a new password first.', mustChangePassword: true });
  }
  next();
};

/** Signed in, even with a temporary password (for "who am I", change password, sign out). */
export const requireSession = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!(await authenticate(req, res))) return;
  next();
};
