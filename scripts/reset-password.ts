/**
 * Emergency password reset, run on the server PC (e.g. if the only Admin forgot their password).
 *
 *   npm run reset-password -- <username> <new temporary password>
 *   npm run reset-password -- admin TempPass123
 *
 * The account is enabled again and must choose a new password at its next sign-in.
 * If the username does not exist, an Admin account with that name is created.
 */
import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { mesAccounts } from '../src/db/schema.ts';
import { createAccount, ensurePlantAndFirstAdmin, resetPassword } from '../src/services/localAuth.ts';

const [usernameArg, password] = process.argv.slice(2);
if (!usernameArg || !password) {
  console.log('Usage: npm run reset-password -- <username> <new temporary password>');
  process.exit(1);
}
const username = usernameArg.trim().toLowerCase();

try {
  await ensurePlantAndFirstAdmin();
  const [account] = await db.select().from(mesAccounts).where(eq(mesAccounts.username, username));
  if (account) {
    await resetPassword(account.id, password);
    await db.update(mesAccounts).set({ active: true }).where(eq(mesAccounts.id, account.id));
    console.log(`Password for "${username}" was reset and the account is enabled.`);
  } else {
    await createAccount({ username, displayName: 'MES Administrator', role: 'admin', password });
    console.log(`Admin account "${username}" was created.`);
  }
  console.log('Sign in with the temporary password; you will be asked to choose a new one.');
  process.exit(0);
} catch (error) {
  console.error('Failed:', error instanceof Error ? error.message : error);
  process.exit(1);
}
