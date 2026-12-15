// Creates or updates a staff account. The password comes from the environment, never from the command line (shell history).
//   DATABASE_URL=... STAFF_PASSWORD='...' node --experimental-strip-types --no-warnings scripts/create-staff.ts owner@example.com "Reem" owner
import { createPool } from '../src/db/pool.ts';
import { hashPassword } from '../src/auth/password.ts';

const [email, name, role] = process.argv.slice(2);
const password = process.env.STAFF_PASSWORD;
if (!email || !name || !['owner', 'employee'].includes(role) || !password || !process.env.DATABASE_URL) {
  console.error('Usage: DATABASE_URL=... STAFF_PASSWORD=... create-staff.ts <email> <name> <owner|employee>');
  process.exit(1);
}
const pool = createPool(process.env.DATABASE_URL);
await pool.query(
  `INSERT INTO staff (email, name, role, password_hash) VALUES ($1, $2, $3, $4)
   ON CONFLICT (email) DO UPDATE SET name = $2, role = $3, password_hash = $4, active = true`,
  [email.toLowerCase(), name, role, await hashPassword(password)]);
console.log(`Saved ${role} ${email}`);
await pool.end();
