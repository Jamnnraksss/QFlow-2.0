import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { generateRecoveryCode, hashRecoveryCode } from '../src/staffSecurity.js';

const db=await mysql.createConnection({host:process.env.DB_HOST||'localhost',
  port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',
  password:process.env.DB_PASSWORD||'',database:process.env.DB_NAME||'qflow2'});
const mode=process.argv[2]||'setup';
const accountName=(process.argv[3]||process.env.STAFF_USERNAME||'staff').trim();
const code=generateRecoveryCode();
try {
  if (!/^[a-zA-Z0-9_.-]{3,60}$/.test(accountName))
    throw Error('Username must be 3–60 letters, digits, underscores, dots or hyphens.');
  if (mode==='setup') {
    const envHash=process.env.STAFF_PASSWORD_HASH||'';
    if (!envHash.startsWith('$2')) throw Error('Set STAFF_PASSWORD_HASH in server/.env first.');
    const [rows]=await db.execute('SELECT id FROM staff_accounts WHERE username=?',[accountName]);
    if (rows.length) {
      console.log(`Staff account "${accountName}" already exists. To issue a NEW recovery code, run: npm run staff:recovery -- ${accountName}`);
    } else {
      await db.execute('INSERT INTO staff_accounts(username,password_hash,recovery_code_hash) VALUES (?,?,?)',
        [accountName,envHash,hashRecoveryCode(code)]);
      console.log(`Staff account "${accountName}" created using your existing .env password hash.`);
      console.log(`PRIVATE RECOVERY CODE (show staff only, save securely):\n${code}`);
    }
  } else if(mode==='recovery') {
    const [result]=await db.execute('UPDATE staff_accounts SET recovery_code_hash=? WHERE username=? AND active=1',
      [hashRecoveryCode(code),accountName]);
    if(!result.affectedRows) throw Error('Staff account not found. First run npm run staff:setup or log in once.');
    console.log(`NEW PRIVATE RECOVERY CODE for "${accountName}":\n${code}`);
    console.log('The previous unused recovery code is now invalid.');
  } else if(mode==='promote' || mode==='demote') {
    const role=mode==='promote'?'admin':'staff';
    const [result]=await db.execute(`UPDATE staff_accounts
      SET role=?,auth_version=auth_version+1 WHERE username=? AND active=1`,[role,accountName]);
    if(result.affectedRows!==1)throw Error('Staff account not found. Create it first using staff:setup or staff:add.');
    console.log(`Account "${accountName}" is now ${role}. Existing sessions were invalidated; log in again.`);
  } else if(mode==='add') {
    const initialPassword=randomBytes(18).toString('base64url');
    const hash=await bcrypt.hash(initialPassword,12);
    await db.execute('INSERT INTO staff_accounts(username,password_hash,recovery_code_hash) VALUES(?,?,?)',
      [accountName,hash,hashRecoveryCode(code)]);
    console.log(`New staff "${accountName}" created. Share credentials privately with this staff member.`);
    console.log(`INITIAL PASSWORD (shown only now):\n${initialPassword}`);
    console.log(`PRIVATE RECOVERY CODE (shown only now):\n${code}`);
  } else throw Error('Use setup, recovery, add, promote or demote.');
} catch(e) {console.error('Setup failed:',e.message); process.exitCode=1;}
finally {await db.end();}
