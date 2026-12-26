import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mysql from 'mysql2/promise';
import http from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { Server } from 'socket.io';
import { estimateWaitingTimes } from './waitTime.js';
import { countTicketsAhead } from './ticketPosition.js';
import { LEVELS, REQUESTER_TYPES, PRIORITIES, windowForLevel } from './queueRules.js';
import { validRecoveryCode, hashRecoveryCode, generateRecoveryCode, validNewPassword } from './staffSecurity.js';
import { isExpoPushToken, sendTurnNotification, getExpoPushReceipt } from './pushNotifications.js';
import { parseServicePayload } from './serviceCatalog.js';
import { parseHistoryFilters } from './historyFilters.js';

const PORT = Number(process.env.PORT || 4000);
const ORIGIN = process.env.WEB_ORIGIN || 'http://localhost:5173';
const allowedOrigins = ORIGIN.split(',').map(s => s.trim());
const app = express();

app.set('trust proxy', 1);

app.use(helmet());
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '16kb' }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: allowedOrigins } });

const fs = await import('fs');

const db = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'qflow2',
  ssl: process.env.DB_HOST?.includes('tidbcloud.com')
    ? {
        ca: fs.readFileSync(
          new URL('../certs/isrgrootx1.pem', import.meta.url)
        ),
        rejectUnauthorized: true
      }
    : undefined,
  waitForConnections: true,
  connectionLimit: 10,
  supportBigNumbers: true,
  bigNumberStrings: true
});

const prioritySql = "CASE WHEN t.priority_type='Regular' THEN 1 ELSE 0 END";

function failure(res, code, message) {
  return res.status(code).json({ error: message });
}

function asyncRoute(fn) {
  return (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);
}

function signal() {
  io.emit('queue:changed', { at: Date.now() });
}

// Access checks use the staff's signed session and the CURRENT database version.
// A password reset invalidates all previously issued session tokens.
async function staffAuth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /i, '');
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (decoded.role !== 'staff' || !validId(decoded.sub))
      return failure(res, 401, 'Staff login required');

    const [accounts] = await db.execute(
      `SELECT id,username,active,auth_version,role
       FROM staff_accounts WHERE id=? LIMIT 1`,
      [Number(decoded.sub)]
    );

    const account = accounts[0];

    if (!account || !account.active ||
        account.auth_version !== decoded.authVersion)
      return failure(res, 401, 'Staff login required');

    req.staff = {
      id: account.id,
      username: account.username,
      windowId: decoded.windowId ? Number(decoded.windowId) : null,
      authVersion: account.auth_version,
      role: account.role
    };

    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' ||
        err.name === 'TokenExpiredError')
      return failure(res, 401, 'Staff login required');

    next(err);
  }
}

function catalogAdminAuth(req, res, next) {
  if (req.staff?.role !== 'admin')
    return failure(res, 403,
      'Only a designated Registrar administrator may edit services');

  next();
}

function staffWindowAuth(req, res, next) {
  if (![1, 2, 3].includes(req.staff?.windowId))
    return failure(res, 403, 'Choose your Registrar window first');

  next();
}

function guardWindow(req, res, next) {
  if (Number(req.params.id) !== req.staff.windowId)
    return failure(res, 403,
      'You can manage tickets only at your selected window');

  next();
}

function signStaffSession(account, windowId = null) {
  if (!process.env.JWT_SECRET ||
      process.env.JWT_SECRET.includes('REPLACE'))
    throw new Error('JWT_SECRET must be configured in server/.env');

  return jwt.sign({
    role: 'staff',
    sub: String(account.id),
    authVersion: account.auth_version,
    ...(windowId ? { windowId } : {})
  }, process.env.JWT_SECRET, { expiresIn: '8h' });
}

function validId(value) {
  return (
    (typeof value === 'string' && /^\d+$/.test(value) && BigInt(value) > 0n) ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
  );
}

const codeHash = (token) =>
  createHash('sha256').update(token).digest('hex');

function generateTicketId() {
  const id = BigInt(`0x${randomBytes(8).toString('hex')}`)
    & ((1n << 63n) - 1n);

  return (id || 1n).toString();
}

function secureHashMatches(providedToken, storedHash) {
  if (
    typeof providedToken !== 'string' ||
    !/^[a-f0-9]{64}$/.test(providedToken) ||
    typeof storedHash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(storedHash)
  ) return false;

  return timingSafeEqual(
    Buffer.from(codeHash(providedToken)),
    Buffer.from(storedHash)
  );
}

// HEALTH CHECK
app.get('/api/health', asyncRoute(async (_req, res) => {
  await db.query('SELECT 1');
  res.json({ ok: true });
}));

// EDUCATIONAL LEVELS
app.get('/api/levels', (_req, res) => res.json(
  Object.entries(LEVELS).map(([code, value]) => ({ code, ...value }))
));

// SERVICES
app.get('/api/services', asyncRoute(async (req, res) => {
  const level = req.query.level;

  if (level && !LEVELS[level])
    return failure(res, 400, 'Unknown educational level');

  const [rows] = level
    ? await db.execute(
        `SELECT s.id,s.name,
          s.avg_service_minutes AS avgServiceMinutes
         FROM services s
         JOIN service_levels sl ON sl.service_id=s.id
         WHERE s.active=1 AND sl.education_level=?
         ORDER BY s.name`,
        [level]
      )
    : await db.query(
        `SELECT id,name,
          avg_service_minutes AS avgServiceMinutes
         FROM services
         WHERE active=1
         ORDER BY name`
      );

  res.json(rows);
}));

// COUNTERS / WINDOWS
app.get('/api/counters', asyncRoute(async (_req, res) => {
  const [rows] = await db.query(
    'SELECT id,label FROM counters WHERE active=1 ORDER BY id'
  );

  res.json(rows);
}));

// PUBLIC QUEUE BOARD
// No student names, guardian details, or cancellation tokens are returned.

async function getQueueSnapshot() {
  const [counters] = await db.query(
    'SELECT id,label FROM counters WHERE active=1 ORDER BY id'
  );

  const [serving] = await db.query(`
    SELECT
      t.ticket_number,
      t.counter_id,
      c.label AS counter_label,
      COALESCE(t.service_name_snapshot,s.name,'General Queue') AS service_name,
      COALESCE(s.avg_service_minutes,5) AS avg_service_minutes,
      TIMESTAMPDIFF(SECOND,t.called_at,NOW()) AS elapsed_seconds
    FROM tickets t
    JOIN counters c ON c.id=t.counter_id
    LEFT JOIN services s ON s.id=t.service_id
    WHERE t.status='serving'
      AND c.active=1
    ORDER BY c.id
  `);

  const [waiting] = await db.query(`
    SELECT
      t.ticket_number,
      t.window_id,
      COALESCE(t.service_name_snapshot,s.name,'General Queue') AS service_name,
      COALESCE(s.avg_service_minutes,5) AS avg_service_minutes,
      t.priority_type
    FROM tickets t
    LEFT JOIN services s ON s.id=t.service_id
    WHERE t.status='waiting'
      AND t.ticket_date=CURRENT_DATE()
    ORDER BY ${prioritySql},t.created_at,t.id
  `);

  const [[counts]] = await db.query(`
    SELECT
      SUM(status='waiting' AND ticket_date=CURRENT_DATE()) AS waiting,
      SUM(status='serving') AS serving,
      SUM(status='completed' AND DATE(completed_at)=CURRENT_DATE()) AS completed_today,
      SUM(status='cancelled' AND DATE(cancelled_at)=CURRENT_DATE()) AS cancelled_today,
      SUM(status='no_show' AND DATE(no_show_at)=CURRENT_DATE()) AS no_show_today
    FROM tickets
  `);

  const estimated = estimateWaitingTimes(counters, serving, waiting);

  return {
    serving: serving.map(t => ({
      ticket_number: t.ticket_number,
      counter_id: t.counter_id,
      counter_label: t.counter_label,
      service_name: t.service_name
    })),

    waiting: estimated.map(t => ({
      ticket_number: t.ticket_number,
      window_id: t.window_id,
      service_name: t.service_name,
      priority_type: t.priority_type,
      estimatedWaitMinutes: t.estimatedWaitMinutes
    })),

    counts: Object.fromEntries(
      Object.entries(counts).map(([k, v]) => [k, Number(v || 0)])
    )
  };
}


app.get('/api/board', asyncRoute(async (_req, res) => {
  res.json(await getQueueSnapshot());
}));


// STUDENT / GUARDIAN QUEUE REGISTRATION
// Daily ticket numbers are generated safely through daily_ticket_sequences.
// College and SHS require a service.
app.post(
  '/api/tickets',
  rateLimit({
    windowMs: 60000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  asyncRoute(async (req, res) => {
    const serviceId =
      req.body.serviceId == null || req.body.serviceId === ''
        ? null
        : Number(req.body.serviceId);

    const educationLevel = String(req.body.educationLevel || '');
    const requesterType = String(req.body.requesterType || '');
    const priorityType = String(req.body.priorityType || 'Regular');
    const priorityReason = String(req.body.priorityReason || '').trim();

    const windowId = windowForLevel(educationLevel);

    const serviceRequired =
      educationLevel === 'college' ||
      educationLevel === 'senior_high';

    if (
      !windowId ||
      !REQUESTER_TYPES.includes(requesterType) ||
      !PRIORITIES.includes(priorityType) ||
      (serviceRequired && !validId(serviceId)) ||
      (!serviceRequired && serviceId !== null)
    ) {
      return failure(
        res,
        400,
        'Please select requester, educational level, and priority. Select a service for College or Senior High.'
      );
    }

    if (
      priorityType === 'Other Priority Group' &&
      (!priorityReason || priorityReason.length > 160)
    ) {
      return failure(res, 400, 'Enter a short priority reason.');
    }

    const cancelToken = randomBytes(32).toString('hex');
    const conn = await db.getConnection();

    try {
      await conn.beginTransaction();

      // Use the database date consistently for ticket numbering.
      const [[dateRow]] = await conn.query(
        `SELECT DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS ticketDate`
      );

      const ticketDate = dateRow.ticketDate;

      // Confirm that the assigned window is active.
      const [activeWindow] = await conn.execute(
        'SELECT id FROM counters WHERE id=? AND active=1 FOR UPDATE',
        [windowId]
      );

      if (!activeWindow.length) {
        await conn.rollback();
        return failure(res, 400, 'This Registrar window is unavailable.');
      }

      // Preserve the selected service name in the ticket record.
      let serviceNameSnapshot = null;

      // Validate services for College and Senior High.
      if (serviceRequired) {
        const [service] = await conn.execute(
          `SELECT s.id,s.name
           FROM services s
           JOIN service_levels sl ON sl.service_id=s.id
           WHERE s.id=? AND s.active=1
             AND sl.education_level=?
           LIMIT 1 FOR UPDATE`,
          [serviceId, educationLevel]
        );

        if (!service.length) {
          await conn.rollback();

          return failure(
            res,
            400,
            'This service is not available for the selected level/window.'
          );
        }

        serviceNameSnapshot = service[0].name;
      }

      // Atomically reserve the next ticket number for today's date.
      // The unique date row and transaction lock prevent duplicate numbers
      // when multiple students register simultaneously.
      await conn.execute(
        `INSERT INTO daily_ticket_sequences
           (ticket_date,last_number)
         VALUES (?,1)
         ON DUPLICATE KEY UPDATE
           last_number=last_number+1`,
        [ticketDate]
      );

      const [[sequence]] = await conn.execute(
        `SELECT last_number
         FROM daily_ticket_sequences
         WHERE ticket_date=?`,
        [ticketDate]
      );

      if (!sequence) {
        throw new Error('Unable to generate the daily ticket number.');
      }

      const ticketNumber =
        `Q-${String(Number(sequence.last_number)).padStart(4, '0')}`;

      const ticketId = generateTicketId();

      const [added] = await conn.execute(
        `INSERT INTO tickets
          (id,ticket_number,ticket_date,service_id,service_name_snapshot,
           priority_type,priority_reason,requester_type,
           education_level,window_id,cancel_token_hash)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        [
          ticketId,
          ticketNumber,
          ticketDate,
          serviceId,
          serviceNameSnapshot,
          priorityType,
          priorityType === 'Other Priority Group'
            ? priorityReason
            : null,
          requesterType,
          educationLevel,
          windowId,
          codeHash(cancelToken)
        ]
      );

      await conn.commit();
      signal();

      res.status(201).json({
        ticketId,
        ticketNumber,
        ticketDate,
        status: 'waiting',
        windowId,
        windowLabel: `Window ${windowId}`,
        cancelToken
      });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  })
);


// INDIVIDUAL TICKET STATUS

// INDIVIDUAL TICKET STATUS
// Ticket numbers are unique within their registration date.
app.get('/api/tickets/:number', asyncRoute(async (req, res) => {
  const [rows] = await db.execute(`
    SELECT
      t.id,
      t.ticket_number AS ticketNumber,
      DATE_FORMAT(t.ticket_date, '%Y-%m-%d') AS ticketDate,
      t.status,
      t.priority_type AS priorityType,
      t.window_id AS windowId,
      COALESCE(t.service_name_snapshot,s.name,'General Queue') AS serviceName,
      c.label AS counterLabel,
      t.created_at AS createdAt
    FROM tickets t
    LEFT JOIN services s ON s.id=t.service_id
    LEFT JOIN counters c ON c.id=t.window_id
    WHERE t.ticket_number=?
      AND t.ticket_date=CURRENT_DATE()
    LIMIT 1
  `, [req.params.number]);

  if (!rows.length)
    return failure(res, 404, 'Ticket not found for today.');

  const ticket = rows[0];

  if (ticket.status === 'waiting') {
    const board = await getQueueSnapshot();

    const i = board.waiting.findIndex(
      t => t.ticket_number === ticket.ticketNumber
    );

    const peopleAhead = countTicketsAhead(
      ticket.ticketNumber,
      ticket.windowId,
      board.waiting,
      board.serving
    );

    return res.json({
      ...ticket,
      estimatedWaitMinutes:
        i < 0 ? null : board.waiting[i].estimatedWaitMinutes,
      peopleAhead
    });
  }

  res.json({
    ...ticket,
    estimatedWaitMinutes: null,
    peopleAhead: null
  });
}));


// SELF-CANCELLATION
// A public ticket number alone cannot cancel a queue entry.

// SELF-CANCELLATION
// A public ticket number alone cannot cancel a queue entry.
app.post(
  '/api/tickets/:number/cancel',
  rateLimit({
    windowMs: 60000,
    limit: 15,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  asyncRoute(async (req, res) => {
    const token = req.body.cancelToken;

    const [rows] = await db.execute(
      `SELECT id,status,cancel_token_hash
       FROM tickets
       WHERE ticket_number=?
         AND ticket_date=CURRENT_DATE()
       LIMIT 1`,
      [req.params.number]
    );

    if (
      !rows.length ||
      !secureHashMatches(token, rows[0].cancel_token_hash)
    ) {
      return failure(
        res,
        403,
        'Cannot cancel: invalid ticket authorization.'
      );
    }

    const [result] = await db.execute(`
      UPDATE tickets
      SET status='cancelled',cancelled_at=NOW()
      WHERE id=?
        AND ticket_date=CURRENT_DATE()
        AND status='waiting'
    `, [rows[0].id]);

       if (result.affectedRows !== 1) {
      return failure(
        res,
        409,
        'This ticket has already been called or finished. Ask staff for assistance.'
      );
    }

    signal();
    res.json({ ok: true, status: 'cancelled' });
  })
);


// REGISTER EXPO PUSH NOTIFICATION TOKEN

// REGISTER EXPO PUSH NOTIFICATION TOKEN
app.post(
  '/api/tickets/:number/push-token',
  rateLimit({
    windowMs: 60000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  asyncRoute(async (req, res) => {
    const { cancelToken, pushToken } = req.body || {};

    if (!isExpoPushToken(pushToken))
      return failure(res, 400, 'Invalid Expo notification token.');

    const [rows] = await db.execute(
      `SELECT id,status,cancel_token_hash
       FROM tickets
       WHERE ticket_number=?
         AND ticket_date=CURRENT_DATE()
       LIMIT 1`,
      [req.params.number]
    );

    if (
      !rows.length ||
      !secureHashMatches(cancelToken, rows[0].cancel_token_hash)
    ) {
      return failure(
        res,
        403,
        'Cannot register notifications: invalid ticket authorization.'
      );
    }

    const [result] = await db.execute(
      `UPDATE tickets
       SET push_token=?
       WHERE id=?
         AND status='waiting'
         AND ticket_date=CURRENT_DATE()`,
      [pushToken, rows[0].id]
    );

       if (result.affectedRows !== 1) {
      const [checkRows] = await db.execute(
        `SELECT status, push_token
         FROM tickets
         WHERE id=?
           AND ticket_date=CURRENT_DATE()
         LIMIT 1`,
        [rows[0].id]
      );

      if (
        !checkRows.length ||
        checkRows[0].status !== 'waiting' ||
        checkRows[0].push_token !== pushToken
      ) {
        return failure(
          res,
          409,
          'Turn notifications can only be registered while waiting.'
        );
      }
    }

    res.json({ ok: true, registered: true });
  })
);


// STAFF LOGIN
// Legacy .env credentials are migrated on the first successful login.
const loginLimiter = rateLimit({
  windowMs: 15 * 60000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

app.post('/api/staff/login', loginLimiter, asyncRoute(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (username.length > 60 || password.length > 200)
    return failure(res, 401, 'Invalid username or password');

  const [rows] = await db.execute(
    'SELECT * FROM staff_accounts WHERE username=? LIMIT 1',
    [username]
  );

  let account = rows[0];

  if (
    !account &&
    username === process.env.STAFF_USERNAME &&
    (process.env.STAFF_PASSWORD_HASH || '').startsWith('$2') &&
    await bcrypt.compare(password, process.env.STAFF_PASSWORD_HASH)
  ) {
    await db.execute(
      `INSERT IGNORE INTO staff_accounts(username,password_hash)
       VALUES(?,?)`,
      [username, process.env.STAFF_PASSWORD_HASH]
    );

    const [created] = await db.execute(
      'SELECT * FROM staff_accounts WHERE username=? LIMIT 1',
      [username]
    );

    account = created[0];
  }

  if (
    !account ||
    !account.active ||
    !(await bcrypt.compare(password, account.password_hash))
  ) {
    return failure(res, 401, 'Invalid username or password');
  }

  res.json({
    token: signStaffSession(account),
    username: account.username,
    role: account.role
  });
}));

// STAFF PASSWORD RESET
// The administrator issues a private one-time recovery code.
const resetLimiter = rateLimit({
  windowMs: 15 * 60000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

app.post('/api/staff/reset-password', resetLimiter, asyncRoute(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const recoveryCode = String(req.body.recoveryCode || '');
  const newPassword = String(req.body.newPassword || '');

  if (
    !validRecoveryCode(recoveryCode) ||
    !validNewPassword(newPassword) ||
    username.length > 60
  ) {
    return failure(
      res,
      400,
      'Use a valid recovery code and a password of 10–72 bytes.'
    );
  }

  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      'SELECT * FROM staff_accounts WHERE username=? FOR UPDATE',
      [username]
    );

    const account = rows[0];
    const suppliedHash = hashRecoveryCode(recoveryCode);
    const expectedHash = account?.recovery_code_hash;

    const verified =
      account &&
      account.active &&
      expectedHash &&
      timingSafeEqual(
        Buffer.from(suppliedHash, 'hex'),
        Buffer.from(expectedHash, 'hex')
      );

    if (!verified) {
      await conn.rollback();

      return failure(
        res,
        400,
        'Invalid username or recovery code. Ask the system administrator for a new recovery code.'
      );
    }

    const nextCode = generateRecoveryCode();
    const passwordHash = await bcrypt.hash(newPassword, 12);

    await conn.execute(
      `UPDATE staff_accounts
       SET password_hash=?,
           recovery_code_hash=?,
           auth_version=auth_version+1,
           password_updated_at=NOW()
       WHERE id=?`,
      [
        passwordHash,
        hashRecoveryCode(nextCode),
        account.id
      ]
    );

    await conn.commit();

    res.json({
      ok: true,
      nextRecoveryCode: nextCode
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// ADMINISTRATOR: VIEW REGISTRAR SERVICES
app.get(
  '/api/staff/services',
  staffAuth,
  catalogAdminAuth,
  asyncRoute(async (_req, res) => {
    const [services] = await db.query(`
      SELECT
        s.id,
        s.name,
        s.avg_service_minutes AS avgServiceMinutes,
        s.active,
        COUNT(DISTINCT CASE
          WHEN t.status IN ('waiting','serving') THEN t.id
        END) AS activeTicketCount
      FROM services s
      LEFT JOIN tickets t ON t.service_id=s.id
      GROUP BY s.id,s.name,s.avg_service_minutes,s.active
      ORDER BY s.name
    `);

    const [links] = await db.query(
      `SELECT
        service_id AS serviceId,
        education_level AS educationLevel
       FROM service_levels`
    );

    res.json(services.map(service => ({
      ...service,
      active: !!service.active,
      activeTicketCount: Number(service.activeTicketCount || 0),
      levels: links
        .filter(link =>
          Number(link.serviceId) === Number(service.id)
        )
        .map(link => link.educationLevel)
    })));
  })
);

// ADMINISTRATOR: ADD SERVICE
app.post(
  '/api/staff/services',
  staffAuth,
  catalogAdminAuth,
  asyncRoute(async (req, res) => {
    let item;

    try {
      item = parseServicePayload(req.body);
    } catch (err) {
      return failure(res, 400, err.message);
    }

    const conn = await db.getConnection();

    try {
      await conn.beginTransaction();

      const [created] = await conn.execute(
        `INSERT INTO services(name,avg_service_minutes,active)
         VALUES(?,?,?)`,
        [
          item.name,
          item.avgServiceMinutes,
          item.active ? 1 : 0
        ]
      );

      for (const level of item.levels) {
        await conn.execute(
          `INSERT INTO service_levels(service_id,education_level)
           VALUES(?,?)`,
          [created.insertId, level]
        );
      }

      await conn.commit();
      signal();

      res.status(201).json({
        id: created.insertId,
        ok: true
      });
    } catch (err) {
      await conn.rollback();

      if (err.code === 'ER_DUP_ENTRY') {
        return failure(res, 409,
          'A service with this name already exists.');
      }

      throw err;
    } finally {
      conn.release();
    }
  })
);

// ADMINISTRATOR: UPDATE SERVICE
app.put(
  '/api/staff/services/:id',
  staffAuth,
  catalogAdminAuth,
  asyncRoute(async (req, res) => {
    if (!validId(req.params.id))
      return failure(res, 400, 'Invalid service ID.');

    let item;

    try {
      item = parseServicePayload(req.body);
    } catch (err) {
      return failure(res, 400, err.message);
    }

    const serviceId = Number(req.params.id);
    const conn = await db.getConnection();

    try {
      await conn.beginTransaction();

      const [found] = await conn.execute(
        'SELECT id FROM services WHERE id=? FOR UPDATE',
        [serviceId]
      );

      if (!found.length) {
        await conn.rollback();
        return failure(res, 404, 'Service not found.');
      }

      const [[usage]] = await conn.execute(
        `SELECT COUNT(*) AS total
         FROM tickets
         WHERE service_id=?
           AND status IN ('waiting','serving')`,
        [serviceId]
      );

      if (Number(usage.total) > 0) {
        await conn.rollback();

        return failure(
          res,
          409,
          'This service has waiting or serving tickets. Finish them before changing its configuration.'
        );
      }

      await conn.execute(
        `UPDATE services
         SET name=?,avg_service_minutes=?,active=?
         WHERE id=?`,
        [
          item.name,
          item.avgServiceMinutes,
          item.active ? 1 : 0,
          serviceId
        ]
      );

      await conn.execute(
        'DELETE FROM service_levels WHERE service_id=?',
        [serviceId]
      );

      for (const level of item.levels) {
        await conn.execute(
          `INSERT INTO service_levels(service_id,education_level)
           VALUES(?,?)`,
          [serviceId, level]
        );
      }

      await conn.commit();
      signal();

      res.json({
        ok: true,
        id: serviceId
      });
    } catch (err) {
      await conn.rollback();

      if (err.code === 'ER_DUP_ENTRY') {
        return failure(res, 409,
          'A service with this name already exists.');
      }

      throw err;
    } finally {
      conn.release();
    }
  })
);

// STAFF SELECTS A WINDOW AFTER SIGNING IN
app.post(
  '/api/staff/select-window',
  staffAuth,
  asyncRoute(async (req, res) => {
    const windowId = Number(req.body.windowId);

    if (![1, 2, 3].includes(windowId))
      return failure(res, 400, 'Choose Window 1, 2, or 3');

    const [rows] = await db.execute(
      'SELECT id,label FROM counters WHERE id=? AND active=1',
      [windowId]
    );

    if (!rows.length)
      return failure(res, 404, 'This Registrar window is unavailable');

    res.json({
      token: signStaffSession({
        id: req.staff.id,
        auth_version: req.staff.authVersion
      }, windowId),
      windowId,
      label: rows[0].label
    });
  })
);

// STAFF HISTORY
app.get(
  '/api/staff/history',
  staffAuth,
  staffWindowAuth,
  asyncRoute(async (req, res) => {
    let filters;

    try {
      filters = parseHistoryFilters(
        req.query,
        req.staff.role,
        req.staff.windowId
      );
    } catch (err) {
      return failure(
        res,
        err.message.includes('assigned window') ? 403 : 400,
        err.message
      );
    }

    const {
      date,
      level,
      page,
      pageSize,
      offset,
      restrictedWindow
    } = filters;

    const where =
      `t.education_level=? AND t.created_at>=? AND
       t.created_at<DATE_ADD(?,INTERVAL 1 DAY)` +
      (restrictedWindow === null ? '' : ' AND t.window_id=?');

    const params = [
      level,
      date,
      date,
      ...(restrictedWindow === null ? [] : [restrictedWindow])
    ];

    const [[summary]] = await db.execute(`
      SELECT
        COUNT(*) AS total,
        SUM(t.status='waiting') AS waiting,
        SUM(t.status='serving') AS serving,
        SUM(t.status='completed') AS completed,
        SUM(t.status='cancelled') AS cancelled,
        SUM(t.status='no_show') AS noShow
      FROM tickets t
      WHERE ${where}
    `, params);

    const [rows] = await db.execute(`
      SELECT
        t.ticket_number AS ticketNumber,
        t.requester_type AS requesterType,
        t.priority_type AS priorityType,
        t.status,
        t.window_id AS windowId,
        COALESCE(t.service_name_snapshot, s.name, 'General Queue') AS serviceName,
        t.created_at AS createdAt,
        t.called_at AS calledAt,
        COALESCE(t.completed_at,t.cancelled_at,t.no_show_at) AS finishedAt
      FROM tickets t
      LEFT JOIN services s ON s.id=t.service_id
      WHERE ${where}
      ORDER BY t.created_at DESC,t.id DESC
      LIMIT ? OFFSET ?
    `, [...params, pageSize, offset]);

    const counts = Object.fromEntries(
      Object.entries(summary).map(
        ([key, value]) => [key, Number(value || 0)]
      )
    );

    res.json({
      date,
      educationLevel: level,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(counts.total / pageSize)),
      counts,
      records: rows
    });
  })
);


// STAFF WINDOW DASHBOARD
app.get(
  '/api/staff/window',
  staffAuth,
  staffWindowAuth,
  asyncRoute(async (req, res) => {
    const windowId = req.staff.windowId;

    const [[counts]] = await db.execute(`
      SELECT
        SUM(status='waiting' AND ticket_date=CURRENT_DATE()) AS waiting,
        SUM(status='serving') AS serving,
        SUM(status='completed' AND DATE(completed_at)=CURRENT_DATE()) AS completed_today,
        SUM(status='cancelled' AND DATE(cancelled_at)=CURRENT_DATE()) AS cancelled_today,
        SUM(status='no_show' AND DATE(no_show_at)=CURRENT_DATE()) AS no_show_today
      FROM tickets
      WHERE window_id=?
    `, [windowId]);

    const [waiting] = await db.execute(`
      SELECT
        t.ticket_number AS ticketNumber,
        t.requester_type AS requesterType,
        t.education_level AS educationLevel,
        t.priority_type AS priorityType,
        COALESCE(t.service_name_snapshot,s.name,'General Queue') AS serviceName,
        t.priority_reason AS priorityReason
      FROM tickets t
      LEFT JOIN services s ON s.id=t.service_id
      WHERE t.window_id=?
        AND t.status='waiting'
        AND t.ticket_date=CURRENT_DATE()
      ORDER BY
        CASE WHEN t.priority_type='Regular' THEN 1 ELSE 0 END,
        t.created_at,t.id
    `, [windowId]);

    // Keep an unfinished serving ticket visible even if it crosses midnight.
    const [serving] = await db.execute(`
      SELECT
        t.ticket_number AS ticketNumber,
        COALESCE(t.service_name_snapshot,s.name,'General Queue') AS serviceName,
        t.priority_type AS priorityType,
        t.priority_reason AS priorityReason,
        t.called_at AS calledAt
      FROM tickets t
      LEFT JOIN services s ON s.id=t.service_id
      WHERE t.counter_id=? AND t.status='serving'
      ORDER BY t.called_at DESC
      LIMIT 1
    `, [windowId]);

    const [recent] = await db.execute(`
      SELECT
        t.ticket_number AS ticketNumber,
        t.status,
        COALESCE(t.service_name_snapshot,s.name,'General Queue') AS serviceName,
        COALESCE(t.completed_at,t.cancelled_at,t.no_show_at) AS occurredAt
      FROM tickets t
      LEFT JOIN services s ON s.id=t.service_id
      WHERE t.window_id=?
        AND t.status IN ('completed','cancelled','no_show')
        AND COALESCE(t.completed_at,t.cancelled_at,t.no_show_at) >= CURRENT_DATE()
        AND COALESCE(t.completed_at,t.cancelled_at,t.no_show_at) < CURRENT_DATE() + INTERVAL 1 DAY
      ORDER BY occurredAt DESC,t.id DESC
      LIMIT 12
    `, [windowId]);

    const board = await getQueueSnapshot();

    const estimates = new Map(
      board.waiting.map(t => [
        t.ticket_number,
        t.estimatedWaitMinutes
      ])
    );

    res.json({
      windowId,
      waiting: waiting.map(t => ({
        ...t,
        estimatedWaitMinutes:
          estimates.get(t.ticketNumber) ?? null
      })),
      serving: serving[0] || null,
      recent,
      counts: Object.fromEntries(
        Object.entries(counts).map(
          ([k, v]) => [k, Number(v || 0)]
        )
      )
    });
  })
);



 // STAFF CALLS NEXT TICKET
app.post(
  '/api/staff/counters/:id/call',
  staffAuth,
  staffWindowAuth,
  guardWindow,
  asyncRoute(async (req, res) => {
    const counterId = Number(req.params.id);

    if (!validId(counterId))
      return failure(res, 400, 'Invalid window');

    const conn = await db.getConnection();

    try {
      await conn.beginTransaction();

      // Lock active windows in a consistent order.
      const [counters] = await conn.query(
        'SELECT id FROM counters WHERE active=1 ORDER BY id FOR UPDATE'
      );

      if (!counters.some(c => Number(c.id) === counterId)) {
        await conn.rollback();
        return failure(res, 404, 'Window unavailable');
      }

      // Do not allow another call while an earlier ticket is unfinished.
      const [busy] = await conn.execute(
        `SELECT id FROM tickets
         WHERE counter_id=? AND status='serving'
         LIMIT 1`,
        [counterId]
      );

      if (busy.length) {
        await conn.rollback();
        return failure(res, 409, 'Complete or mark No-show first');
      }

      // Only tickets registered today can be called.
      const [next] = await conn.execute(`
        SELECT t.id,t.ticket_number,t.push_token
        FROM tickets t
        WHERE t.status='waiting'
          AND t.window_id=?
          AND t.ticket_date=CURRENT_DATE()
        ORDER BY ${prioritySql},t.created_at,t.id
        LIMIT 1 FOR UPDATE
      `, [counterId]);

      console.log('NEXT TICKET:', next[0]);
console.log('TICKET ID TYPE:', typeof next[0]?.id);

      if (!next.length) {
        await conn.rollback();
        return failure(
          res,
          404,
          'No tickets waiting for this window'
        );
      }

      const [changed] = await conn.execute(`
        UPDATE tickets
        SET status='serving',counter_id=?,called_at=NOW()
        WHERE id=? AND status='waiting'
      `, [counterId, next[0].id]);

      if (changed.affectedRows !== 1) {
        await conn.rollback();
        return failure(res, 409, 'Ticket changed. Try again.');
      }

      await conn.commit();
      signal();

      // A push notification failure must not prevent calling a ticket.
      if (next[0].push_token) {
        sendTurnNotification(
          next[0].push_token,
          next[0].ticket_number,
          counterId
        ).then(receiptId => {
          if (!receiptId) {
            console.warn(`[push] Expo accepted ${next[0].ticket_number}, but returned no receipt ID.`);
            return;
          }

          console.info(`[push] Expo accepted notification for ${next[0].ticket_number}; checking delivery receipt.`);
          setTimeout(async () => {
            try {
              const receipt = await getExpoPushReceipt(receiptId);
              if (!receipt) {
                console.warn(`[push] No delivery receipt available yet for ${next[0].ticket_number}.`);
              } else if (receipt.status === 'error') {
                console.error(`[push] Delivery failed for ${next[0].ticket_number}:`, receipt.message || receipt.details?.error || 'Unknown Expo delivery error');
              } else {
                console.info(`[push] Delivery receipt OK for ${next[0].ticket_number}.`);
              }
            } catch (err) {
              console.warn(`[push] Could not check receipt for ${next[0].ticket_number}:`, err.message);
            }
          }, 15000).unref?.();
        }).catch(err =>
          console.warn(`[push] Send failed for ${next[0].ticket_number}:`, err.message)
        );
      } else {
        console.info(`[push] No device token registered for ${next[0].ticket_number}.`);
      }

      res.json({
        ticketNumber: next[0].ticket_number,
        windowId: counterId
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  })
);



// STAFF COMPLETES TICKET
app.post(
  '/api/staff/counters/:id/complete',
  staffAuth,
  staffWindowAuth,
  guardWindow,
  asyncRoute(async (req, res) => {
    const counterId = Number(req.params.id);

    if (!validId(counterId))
      return failure(res, 400, 'Invalid window');

    const [result] = await db.execute(`
      UPDATE tickets
      SET status='completed',completed_at=NOW()
      WHERE counter_id=? AND status='serving'
    `, [counterId]);

    if (result.affectedRows !== 1)
      return failure(res, 404, 'No active ticket at this window');

    signal();
    res.json({ ok: true });
  })
);

// STAFF MARKS TICKET AS NO-SHOW
app.post(
  '/api/staff/counters/:id/no-show',
  staffAuth,
  staffWindowAuth,
  guardWindow,
  asyncRoute(async (req, res) => {
    const counterId = Number(req.params.id);

    if (!validId(counterId))
      return failure(res, 400, 'Invalid window');

    const [result] = await db.execute(`
      UPDATE tickets
      SET status='no_show',no_show_at=NOW()
      WHERE counter_id=? AND status='serving'
    `, [counterId]);

    if (result.affectedRows !== 1)
      return failure(res, 404, 'No called ticket at this window');

    signal();
    res.json({ ok: true, status: 'no_show' });
  })
);

// GENERAL ERROR HANDLER
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({
    error: 'Server error. Check the backend terminal.'
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`QFlow API ready on port ${PORT}`);
});