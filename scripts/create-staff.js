// Usage: npm run create-staff -- <login-name> [admin|supporter]
import { newRecoveryCode } from '../src/security.js';
import { createUser } from '../src/server.js';

const [username, role = 'admin'] = process.argv.slice(2);
if (!/^[a-z0-9_]{3,20}$/i.test(username ?? '') || !['admin', 'supporter'].includes(role)) {
  console.error('Usage: npm run create-staff -- <login-name> [admin|supporter]\nThe name needs 3 to 20 letters or numbers.');
  process.exit(1);
}
const password = newRecoveryCode();
const made = await createUser(username, password, role);
if (!made) { console.error('That name is already used.'); process.exit(1); }
console.log(`Added ${role} "${username}".\nPassword:      ${password}\nRecovery code: ${made.code}\nThese are shown once. Log in at /login and change the password.`);
process.exit(0);
