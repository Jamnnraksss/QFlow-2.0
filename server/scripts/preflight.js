/** Read-only database readiness report. Does not write to tables or create test tickets. */
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { assessReadiness, REQUIRED_TABLES, REQUIRED_COLUMNS } from '../src/readiness.js';

const database=process.env.DB_NAME||'qflow2';
let db;
try {
  db=await mysql.createConnection({host:process.env.DB_HOST||'localhost',
    port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',
    password:process.env.DB_PASSWORD||'',database});
  const [tableRows]=await db.execute('SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA=?',[database]);
  const tables=tableRows.map(row=>row.name);
  const columns={};
  for(const table of [...REQUIRED_TABLES]) {
    if(!tables.includes(table))continue;
    const [rows]=await db.execute(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=? AND TABLE_NAME=?`,[database,table]);
    columns[table]=rows.map(r=>r.name);
  }
  let activeWindows=[];
  if(tables.includes('counters')){
    const [rows]=await db.query('SELECT id FROM counters WHERE active=1 AND id IN (1,2,3)');
    activeWindows=rows.map(r=>Number(r.id));
  }
  const servicesByLevel={};
  if(tables.includes('services') && tables.includes('service_levels') &&
     REQUIRED_COLUMNS.services.every(c=>columns.services.includes(c))){
    const [rows]=await db.query(`SELECT sl.education_level AS level, COUNT(DISTINCT s.id) AS total
      FROM service_levels sl JOIN services s ON s.id=sl.service_id
      WHERE s.active=1 GROUP BY sl.education_level`);
    for(const r of rows)servicesByLevel[r.level]=Number(r.total);
  }
  let adminCount=0;
  if(tables.includes('staff_accounts')&&columns.staff_accounts.includes('role')){
    const [[row]]=await db.query("SELECT COUNT(*) AS total FROM staff_accounts WHERE active=1 AND role='admin'");
    adminCount=Number(row.total);
  }
  const result=assessReadiness({tables,columns,activeWindows,servicesByLevel,adminCount});
  console.log('QFlow 2.0 — READ-ONLY database readiness report');
  console.log('Database:',database);
  console.log('Active services per educational level:');
  for(const [name,count] of Object.entries(servicesByLevel))console.log(`  ${name}: ${count}`);
  if(result.blockers.length)for(const line of result.blockers)console.log('BLOCKER:',line);
  else console.log('Core schema, windows and service coverage: OK');
  for(const line of result.warnings)console.log('WARNING:',line);
  console.log(result.readyForQueueTests?'READY FOR MANUAL QUEUE TESTING':'FIX BLOCKERS BEFORE FULL QUEUE TESTING');
  if(result.blockers.length)process.exitCode=1;
} catch (error) {
  console.error('Preflight could not inspect MySQL:',error.message);
  console.error('Check XAMPP MySQL and server/.env. No changes were made.');
  process.exitCode=1;
} finally {if(db)await db.end();}
