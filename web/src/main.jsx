
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import './style.css';

const API = (import.meta.env.VITE_API_URL ||
  `${window.location.protocol}//${window.location.hostname}:4000`).replace(/\/+$/, '');

const labels = {
  elementary: 'Elementary / Grade School',
  junior_high: 'Junior High School',
  college: 'College',
  senior_high: 'Senior High School'
};

async function request(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

function waitLabel(value) {
  return value == null
    ? 'ETA unavailable'
    : Number(value) === 0
      ? 'Next'
      : `~${value} min`;
}

function useCounters() {
  const [counters, setCounters] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const reload = () => request('/api/counters')
      .then(rows => {
        if (active) {
          setCounters(rows);
          setError('');
        }
      })
      .catch(err => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    reload();

    const timer = setInterval(reload, 10000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return { counters, error, loading };
}

function useBoard() {
  const [board, setBoard] = useState({
    serving: [],
    waiting: [],
    counts: {
      waiting: 0,
      serving: 0,
      completed_today: 0,
      cancelled_today: 0,
      no_show_today: 0
    }
  });

  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  useEffect(() => {
    let active = true;

    const reload = () => request('/api/board')
      .then(value => {
        if (active) {
          setBoard(value);
          setError('');
          setLastUpdated(Date.now());
        }
      })
      .catch(err => {
        if (active) setError(err.message);
      });

    reload();

    const timer = setInterval(reload, 5000);
    const socket = io(API, { reconnection: true });

    socket.on('queue:changed', reload);

    return () => {
      active = false;
      clearInterval(timer);
      socket.disconnect();
    };
  }, []);

  return { board, error, lastUpdated };
}

function Logo({ dark = false }) {
  return (
    <img
      className="brand-logo"
      src={dark ? '/qflow-logo-dark.png' : '/qflow-logo-white.png'}
      alt="QFlow"
    />
  );
}

/* PUBLIC QUEUE MONITOR */

function Monitor() {
  const { board, error, lastUpdated } = useBoard();
  const {
    counters,
    error: counterError,
    loading: countersLoading
  } = useCounters();

  return (
    <div className="monitor">
      <header>
        <Logo />
        <p>NOW SERVING · REGISTRAR OFFICE</p>
      </header>

      {error && (
        <p className="live-warning" role="alert">
          Live queue data unavailable. Showing last received data. {error}
        </p>
      )}

      {counterError && (
        <p className="live-warning" role="alert">
          Could not load Registrar windows. Retrying automatically: {counterError}
        </p>
      )}

      {!error && lastUpdated && (
        <p className="monitor-updated">
          Queue data updated at {new Date(lastUpdated).toLocaleTimeString()}
        </p>
      )}

      {countersLoading && (
        <p className="monitor-updated">Loading Registrar windows…</p>
      )}

      <div className="monitor-grid">
        {counters.map(counter => {
          const serving = board.serving.find(
            ticket => Number(ticket.counter_id) === Number(counter.id)
          );

          return (
            <article key={counter.id} className="monitor-card">
              <h2>{counter.label.toUpperCase()}</h2>
              <strong>{serving?.ticket_number || '—'}</strong>
              <span>
                {error
                  ? 'LAST KNOWN STATUS'
                  : serving
                    ? 'NOW SERVING'
                    : 'AVAILABLE'}
              </span>
            </article>
          );
        })}
      </div>

      <div className="monitor-msg">
        <h2>IS YOUR NUMBER ON THE SCREEN?</h2>
        <p>Please proceed to your assigned window.</p>
      </div>

      <div className="upnext-grid">
        {counters.map(counter => (
          <div key={counter.id}>
            <b>WINDOW {counter.id} — UP NEXT</b>
            <p>
              {board.waiting
                .filter(ticket => Number(ticket.window_id) === Number(counter.id))
                .slice(0, 4)
                .map(ticket =>
                  `${ticket.ticket_number} (${waitLabel(ticket.estimatedWaitMinutes)})`
                )
                .join(' • ') || 'No waiting tickets'}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* SHARED OPTIONS */

const LEVEL_CHOICES = [
  ['elementary', 'Elementary'],
  ['junior_high', 'Junior High'],
  ['senior_high', 'Senior High'],
  ['college', 'College']
];

const blankService = () => ({
  name: '',
  avgServiceMinutes: '5',
  levels: ['senior_high'],
  active: true
});

/* ADMINISTRATOR SERVICE CATALOG */

function ServiceCatalog({ token, onBack, onLogout }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blankService);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const editorRef = useRef(null);

  async function reload() {
    setLoading(true);

    try {
      const result = await request('/api/staff/services', {
        headers: { Authorization: `Bearer ${token}` }
      });

      setItems(result);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
  }, [token]);

  function resetForm() {
    setForm(blankService());
    setEditingId(null);
  }

  function edit(item) {
    if (busy || item.activeTicketCount > 0) return;

    setForm({
      name: item.name,
      avgServiceMinutes: String(item.avgServiceMinutes),
      levels: [...item.levels],
      active: item.active
    });

    setEditingId(item.id);
    setMessage('');
    setError('');

    editorRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  }

  async function save(event) {
    event.preventDefault();

    if (busy) return;

    if (
      editingId &&
      !form.active &&
      items.find(item => item.id === editingId)?.active &&
      !window.confirm(
        'Deactivate this service? Students will no longer be able to select it.'
      )
    ) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const url = editingId
        ? `/api/staff/services/${editingId}`
        : '/api/staff/services';

      await request(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...form,
          avgServiceMinutes: Number(form.avgServiceMinutes)
        })
      });

      setMessage(editingId ? 'Service updated.' : 'Service added.');
      resetForm();
      await reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function toggleLevel(level) {
    setForm(old => ({
      ...old,
      levels: old.levels.includes(level)
        ? old.levels.filter(value => value !== level)
        : [...old.levels, level]
    }));
  }

  const levelCoverage = LEVEL_CHOICES.map(([code, label]) => ({
    code,
    label,
    count: items.filter(
      item => item.active && item.levels.includes(code)
    ).length
  }));

  const query = search.trim().toLowerCase();

  const visibleItems = items.filter(item => {
    if (statusFilter === 'active' && !item.active) return false;
    if (statusFilter === 'inactive' && item.active) return false;

    return !query ||
      item.name.toLowerCase().includes(query) ||
      item.levels.some(level =>
        (labels[level] || level).toLowerCase().includes(query)
      );
  });

  return (
    <div className="catalog-page">
      <header className="catalog-top">
        <div className="catalog-identity">
          <Logo dark />
          <span className="catalog-header-divider" aria-hidden="true" />
          <span>Registrar Portal</span>
        </div>

        <div className="catalog-top-actions">
          <button
            type="button"
            className="catalog-header-button"
            onClick={onBack}
          >
            ← Dashboard
          </button>

          <button
            type="button"
            className="catalog-signout"
            onClick={onLogout}
          >
            Log out
          </button>
        </div>
      </header>

      <main className="catalog-main">
        <div className="catalog-title-row">
          <div>
            <span className="catalog-eyebrow">ADMIN / SERVICES</span>
            <h1>Registrar services</h1>
          </div>

          <span className="catalog-total">
            {loading ? '…' : items.length} services
          </span>
        </div>

        <section
          className="catalog-coverage"
          aria-label="Active services by educational level"
        >
          <div className="catalog-section-heading">
            <h2>Service coverage</h2>
            <span>Active by level</span>
          </div>

          <div className="coverage-grid">
            {levelCoverage.map(item => (
              <article
                key={item.code}
                className={`coverage-card${
                  !loading && item.count === 0 ? ' coverage-empty' : ''
                }`}
              >
                <div className="coverage-card-top">
                  <span>{item.label}</span>
                  <span className="coverage-indicator" aria-hidden="true" />
                </div>

                <div className="coverage-number">
                  {loading ? '—' : item.count}
                </div>

                <small>
                  {!loading && item.count === 0
                    ? 'Needs a service'
                    : item.count === 1
                      ? 'active service'
                      : 'active services'}
                </small>
              </article>
            ))}
          </div>
        </section>

        {message && (
          <p className="catalog-notice" role="status">{message}</p>
        )}

        {error && (
          <p className="catalog-error" role="alert">{error}</p>
        )}

        <div className="catalog-workspace">
          <section
            ref={editorRef}
            className="catalog-editor"
            aria-label={editingId ? 'Edit service' : 'Add service'}
          >
            <div className="catalog-editor-heading">
              <div>
                <span className="catalog-eyebrow">SERVICE DETAILS</span>
                <h2>{editingId ? 'Edit service' : 'New service'}</h2>
              </div>

              {editingId && (
                <button
                  type="button"
                  className="catalog-cancel"
                  onClick={resetForm}
                >
                  Cancel
                </button>
              )}
            </div>

            <form className="catalog-form" onSubmit={save}>
              <label className="catalog-field">
                <span>Service name</span>
                <input
                  maxLength="120"
                  required
                  value={form.name}
                  onChange={event =>
                    setForm({ ...form, name: event.target.value })
                  }
                  placeholder="e.g. Transcript of Records"
                />
              </label>

              <label className="catalog-field">
                <span>Processing time <small>(minutes)</small></span>
                <input
                  type="number"
                  min="1"
                  max="240"
                  step="1"
                  required
                  value={form.avgServiceMinutes}
                  onChange={event =>
                    setForm({
                      ...form,
                      avgServiceMinutes: event.target.value
                    })
                  }
                />
              </label>

              <fieldset className="catalog-level-field">
                <legend>Educational levels</legend>

                <div className="catalog-level-options">
                  {LEVEL_CHOICES.map(([value, label]) => (
                    <label
                      key={value}
                      className={`catalog-level-option${
                        form.levels.includes(value) ? ' is-selected' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={form.levels.includes(value)}
                        onChange={() => toggleLevel(value)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <label className="catalog-availability">
                <div>
                  <b>Available</b>
                  <small>Visible in the student app</small>
                </div>

                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={event =>
                    setForm({ ...form, active: event.target.checked })
                  }
                  aria-label="Available in the student app"
                />
              </label>

              <button className="catalog-submit" disabled={busy}>
                {busy
                  ? 'Saving…'
                  : editingId
                    ? 'Save changes'
                    : '+ Add service'}
              </button>
            </form>
          </section>

          <section className="catalog-directory" aria-label="Existing services">
            <div className="catalog-directory-header">
              <div>
                <span className="catalog-eyebrow">SERVICE DIRECTORY</span>
                <h2>
                  All services <span>{items.length}</span>
                </h2>
              </div>

              <button
                type="button"
                className="catalog-refresh"
                disabled={loading}
                onClick={reload}
              >
                ↻ Refresh
              </button>
            </div>

            <div className="catalog-toolbar">
              <label className="catalog-search">
                <span className="catalog-search-icon" aria-hidden="true">
                  ⌕
                </span>

                <input
                  type="search"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  placeholder="Search services"
                  aria-label="Search services"
                />
              </label>

              <div
                className="catalog-filters"
                role="group"
                aria-label="Filter services by status"
              >
                {[['all', 'All'], ['active', 'Active'], ['inactive', 'Inactive']].map(
                  ([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={statusFilter === value}
                      onClick={() => setStatusFilter(value)}
                      className={statusFilter === value ? 'is-active' : ''}
                    >
                      {label}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="catalog-table-wrap">
              <table className="catalog-table">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Levels</th>
                    <th>Time</th>
                    <th>Status</th>
                    <th>Open</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>

                <tbody>
                  {visibleItems.map(item => (
                    <tr
                      key={item.id}
                      className={editingId === item.id ? 'is-editing' : ''}
                    >
                      <td className="catalog-service-name">{item.name}</td>

                      <td>
                        <div className="catalog-level-tags">
                          {item.levels.length
                            ? item.levels.map(value => (
                                <span key={value} className="catalog-level-tag">
                                  {LEVEL_CHOICES.find(([level]) => level === value)?.[1] || value}
                                </span>
                              ))
                            : <span className="catalog-muted">—</span>}
                        </div>
                      </td>

                      <td className="catalog-time">
                        {item.avgServiceMinutes} min
                      </td>

                      <td>
                        <span
                          className={`catalog-status ${
                            item.active ? 'is-enabled' : 'is-disabled'
                          }`}
                        >
                          {item.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      <td className="catalog-open-count">
                        {item.activeTicketCount}
                      </td>

                      <td>
                        <button
                          type="button"
                          className="catalog-edit-button"
                          onClick={() => edit(item)}
                          disabled={busy || item.activeTicketCount > 0}
                          title={
                            item.activeTicketCount > 0
                              ? 'Finish open tickets before editing'
                              : 'Edit service'
                          }
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {loading && (
                <p className="catalog-empty-state">Loading services…</p>
              )}

              {!loading && !items.length && !error && (
                <p className="catalog-empty-state">No services added yet.</p>
              )}

              {!loading && items.length > 0 && visibleItems.length === 0 && (
                <p className="catalog-empty-state">No matching services.</p>
              )}
            </div>

            <div className="catalog-footer">
              <span>{visibleItems.length} of {items.length} services</span>
              <span>Finish open tickets before editing.</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

/* QUEUE HISTORY */

const WINDOW_LEVELS = {
  1: ['elementary', 'junior_high'],
  2: ['college'],
  3: ['senior_high']
};

function localDateString() {
  const today = new Date();

  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

function shortTime(value) {
  return value
    ? new Date(value).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—';
}

function QueueHistory({ token, role, windowId }) {
  const available = role === 'admin'
    ? LEVEL_CHOICES
    : LEVEL_CHOICES.filter(([code]) =>
        WINDOW_LEVELS[windowId]?.includes(code)
      );

  const [date, setDate] = useState(localDateString);
  const [level, setLevel] = useState(
    () => available[0]?.[0] || 'elementary'
  );
  const [page, setPage] = useState(1);
  const [reloadTick, setReloadTick] = useState(0);
  const [response, setResponse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    setLoading(true);

    const query = new URLSearchParams({
      date,
      level,
      page: String(page)
    });

    request(`/api/staff/history?${query}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(result => {
        if (active) {
          setResponse(result);
          setError('');
        }
      })
      .catch(err => {
        if (active) {
          setResponse(null);
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, date, level, page, reloadTick]);

  const counts = response?.counts || {};
  const records = response?.records || [];

  return (
    <section className="history-screen">
      <div className="staff-page-heading">
        <div>
          <span className="staff-kicker">RECORDS</span>
          <h1>Queue history</h1>
          <p>Find tickets by date and educational level.</p>
        </div>

        <button
          type="button"
          className="staff-outline-button"
          onClick={() => setReloadTick(value => value + 1)}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      <div className="history-filters">
        <label>
          Date
          <input
            type="date"
            value={date}
            onChange={event => {
              setDate(event.target.value);
              setPage(1);
            }}
          />
        </label>

        <label>
          Educational level
          <select
            value={level}
            onChange={event => {
              setLevel(event.target.value);
              setPage(1);
            }}
          >
            {available.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="staff-outline-button history-today"
          onClick={() => {
            setDate(localDateString());
            setPage(1);
          }}
        >
          Today
        </button>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="history-summary">
        <div><b>{loading ? '…' : counts.total || 0}</b><span>Tickets</span></div>
        <div><b>{loading ? '…' : counts.completed || 0}</b><span>Completed</span></div>
        <div><b>{loading ? '…' : counts.cancelled || 0}</b><span>Cancelled</span></div>
        <div><b>{loading ? '…' : counts.noShow || 0}</b><span>No-show</span></div>
      </div>

      <div className="panel history-panel">
        <div className="staff-panel-heading">
          <h2>Records</h2>
          <span>{loading ? 'Loading…' : `${counts.total || 0} found`}</span>
        </div>

        <div className="table-wrap">
          <table className="staff-table history-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Registered</th>
                <th>Service</th>
                <th>Requester</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Finished</th>
              </tr>
            </thead>

            <tbody>
              {records.map(ticket => (
                <tr key={ticket.ticketNumber}>
                  <td className="staff-ticket">{ticket.ticketNumber}</td>
                  <td>{shortTime(ticket.createdAt)}</td>
                  <td>{ticket.serviceName}</td>
                  <td>{ticket.requesterType === 'guardian' ? 'Guardian' : 'Student'}</td>
                  <td>{ticket.priorityType}</td>
                  <td>
                    <span className={`history-status history-status--${ticket.status}`}>
                      {ticket.status === 'no_show'
                        ? 'No-show'
                        : ticket.status.charAt(0).toUpperCase() + ticket.status.slice(1)}
                    </span>
                  </td>
                  <td>{shortTime(ticket.finishedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!loading && !error && records.length === 0 && (
          <p className="staff-empty">No records for this date and level.</p>
        )}

        {loading && <p className="staff-empty">Loading records…</p>}

        {response && response.totalPages > 1 && (
          <div className="history-pagination">
            <button
              className="staff-outline-button"
              disabled={loading || page <= 1}
              onClick={() => setPage(value => value - 1)}
            >
              Previous
            </button>

            <span>Page {page} of {response.totalPages}</span>

            <button
              className="staff-outline-button"
              disabled={loading || page >= response.totalPages}
              onClick={() => setPage(value => value + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>

      <p className="history-footnote">
        Records are grouped by the date each ticket was issued. Records remain available while saved in the database.
      </p>
    </section>
  );
}

/* STAFF APPLICATION */

function Staff() {
  const [username, setUsername] = useState('staff');
  const [password, setPassword] = useState('');

  // Password visibility controls
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [token, setToken] = useState(
    () => sessionStorage.getItem('staffToken') || ''
  );

  const [accountRole, setAccountRole] = useState(
    () => sessionStorage.getItem('staffRole') || 'staff'
  );

  const [showCatalog, setShowCatalog] = useState(false);
  const [staffView, setStaffView] = useState('queue');

  const [selectedWindow, setSelectedWindow] = useState(
    () => Number(sessionStorage.getItem('staffWindow')) || null
  );

  const {
    counters: windows,
    error: windowsError,
    loading: windowsLoading
  } = useCounters();

  const staffReloadRef = useRef(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const [mode, setMode] = useState('login');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [nextRecoveryCode, setNextRecoveryCode] = useState('');

  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function logout() {
    sessionStorage.removeItem('staffToken');
    sessionStorage.removeItem('staffWindow');
    sessionStorage.removeItem('staffRole');

    setToken('');
    setSelectedWindow(null);
    setShowCatalog(false);
    setStaffView('queue');
    setAccountRole('staff');
    setData(null);
    setMode('login');
    setMessage('');
    setPassword('');
    setShowPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setError('');
    setLastUpdated(null);
  }

  useEffect(() => {
    if (!token || !selectedWindow) {
      setData(null);
      staffReloadRef.current = null;
      return;
    }

    let active = true;

    const reload = () => request('/api/staff/window', {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(result => {
        if (active) {
          setData(result);
          setError('');
          setLastUpdated(Date.now());
        }
      })
      .catch(err => {
        if (!active) return;

        if ([
          'Staff login required',
          'Choose your Registrar window first'
        ].includes(err.message)) {
          logout();
        } else {
          setError(err.message);
        }
      });

    staffReloadRef.current = reload;

    reload();

    const timer = setInterval(reload, 4000);
    const socket = io(API, { reconnection: true });

    socket.on('queue:changed', reload);

    return () => {
      active = false;
      staffReloadRef.current = null;
      clearInterval(timer);
      socket.disconnect();
    };
  }, [token, selectedWindow]);

  async function login(event) {
    event.preventDefault();

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const result = await request('/api/staff/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });

      sessionStorage.setItem('staffToken', result.token);
      sessionStorage.removeItem('staffWindow');
      sessionStorage.setItem('staffRole', result.role || 'staff');

      setAccountRole(result.role || 'staff');
      setSelectedWindow(null);
      setStaffView('queue');
      setToken(result.token);
      setPassword('');
      setShowPassword(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();

    setError('');
    setMessage('');

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);

    try {
      const result = await request('/api/staff/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          username,
          recoveryCode,
          newPassword
        })
      });

      setNextRecoveryCode(result.nextRecoveryCode);
      setRecoveryCode('');
      setNewPassword('');
      setConfirmPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setMode('saved-code');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function selectWindow(id) {
    setBusy(true);
    setError('');
    setMessage('');

    try {
      const result = await request('/api/staff/select-window', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ windowId: id })
      });

      sessionStorage.setItem('staffToken', result.token);
      sessionStorage.setItem('staffWindow', String(result.windowId));

      setToken(result.token);
      setSelectedWindow(result.windowId);
      setStaffView('queue');
    } catch (err) {
      if (err.message === 'Staff login required') {
        logout();
        setError('Please sign in again.');
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function queueAction(action) {
    if (
      action === 'no-show' &&
      !window.confirm('Mark the current ticket as NO-SHOW? This will release your window.')
    ) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const actionResult = await request(
        `/api/staff/counters/${selectedWindow}/${action}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      setMessage(
        action === 'call'
          ? `${actionResult.ticketNumber} called to Window ${selectedWindow}.`
          : action === 'complete'
            ? 'Service completed.'
            : 'Ticket marked No-show.'
      );

      const result = await request('/api/staff/window', {
        headers: { Authorization: `Bearer ${token}` }
      });

      setData(result);
      setLastUpdated(Date.now());
    } catch (err) {
      if (err.message === 'Staff login required') {
        logout();
        setError('Session expired. Please sign in again.');
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  /* STAFF LOGIN */

  if (!token && mode === 'login') {
    return (
      <div className="login-screen">
        <form className="login-card" onSubmit={login}>
          <Logo dark />

          <div className="login-heading">
            <span className="login-eyebrow">QFLOW · REGISTRAR PORTAL</span>
            <h1>Welcome back</h1>
            <p>Sign in to manage your assigned Registrar window.</p>
          </div>

          <label className="login-field">
            <span>Username</span>
            <input
              autoComplete="username"
              value={username}
              onChange={event => setUsername(event.target.value)}
              required
              placeholder="Enter your username"
            />
          </label>

          <div className="login-field">
            <label htmlFor="staff-password">Password</label>

            <div className="password-field">
              <input
                id="staff-password"
                autoComplete="current-password"
                value={password}
                type={showPassword ? 'text' : 'password'}
                onChange={event => setPassword(event.target.value)}
                required
                placeholder="Enter your password"
              />

              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword(value => !value)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button className="login-submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <button
            type="button"
            className="text-button"
            onClick={() => {
              setMode('forgot');
              setError('');
            }}
          >
            Forgot password?
          </button>

          {error && <p className="error" role="alert">{error}</p>}
        </form>
      </div>
    );
  }

  /* PASSWORD RECOVERY */

  if (!token && mode === 'forgot') {
    return (
      <div className="login-screen">
        <form className="login-card" onSubmit={resetPassword}>
          <Logo dark />

          <div className="login-heading">
            <span className="login-eyebrow">ACCOUNT RECOVERY</span>
            <h1>Reset staff password</h1>
            <p>
              Enter the one-time recovery code supplied by your QFlow system administrator.
              No SMS or email is required.
            </p>
          </div>

          <label className="login-field">
            <span>Username</span>
            <input
              value={username}
              onChange={event => setUsername(event.target.value)}
              required
              autoComplete="username"
            />
          </label>

          <label className="login-field">
            <span>Recovery code</span>
            <input
              value={recoveryCode}
              onChange={event => setRecoveryCode(event.target.value)}
              placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx"
              required
              autoComplete="off"
            />
          </label>

          <div className="login-field">
            <label htmlFor="new-password">New password</label>

            <div className="password-field">
              <input
                id="new-password"
                value={newPassword}
                onChange={event => setNewPassword(event.target.value)}
                type={showNewPassword ? 'text' : 'password'}
                minLength="10"
                required
                autoComplete="new-password"
                placeholder="At least 10 characters"
              />

              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowNewPassword(value => !value)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showNewPassword}
              >
                {showNewPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div className="login-field">
            <label htmlFor="confirm-password">Confirm new password</label>

            <div className="password-field">
              <input
                id="confirm-password"
                value={confirmPassword}
                onChange={event => setConfirmPassword(event.target.value)}
                type={showConfirmPassword ? 'text' : 'password'}
                minLength="10"
                required
                autoComplete="new-password"
                placeholder="Re-enter your password"
              />

              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowConfirmPassword(value => !value)}
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showConfirmPassword}
              >
                {showConfirmPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button className="login-submit" disabled={busy}>
            {busy ? 'Resetting…' : 'Reset password'}
          </button>

          <button
            type="button"
            className="text-button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Back to sign in
          </button>

          {error && <p className="error" role="alert">{error}</p>}
        </form>
      </div>
    );
  }

  /* DISPLAY THE NEW RECOVERY CODE */

  if (!token && mode === 'saved-code') {
    return (
      <div className="login-screen">
        <div className="login-card">
          <Logo dark />

          <div className="login-heading">
            <span className="login-eyebrow">ACCOUNT SECURITY</span>
            <h1>Password updated</h1>
            <p>
              Your password has been changed and all previous sessions were signed out.
            </p>
          </div>

          <div className="recovery-box">
            <b>Save your NEXT one-time recovery code:</b>
            <code>{nextRecoveryCode}</code>
            <small>
              Keep this private. It is only shown here. The previous recovery code will no longer work.
            </small>
          </div>

          <button
            className="login-submit"
            onClick={() => {
              setNextRecoveryCode('');
              setMode('login');
              setError('');
            }}
          >
            I've saved my code — Sign in
          </button>
        </div>
      </div>
    );
  }

  /* SELECT REGISTRAR WINDOW */

  if (token && showCatalog && accountRole === 'admin') {
    return (
      <ServiceCatalog
        token={token}
        onBack={() => setShowCatalog(false)}
        onLogout={logout}
      />
    );
  }

  if (token && !selectedWindow) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <Logo dark />

          <div className="login-heading">
            <span className="login-eyebrow">QFLOW · STAFF ACCESS</span>
            <h1>Select your Registrar window</h1>
            <p>
              Only tickets for the selected window will appear in your dashboard.
            </p>
          </div>

          {windows
            .filter(windowItem => [1, 2, 3].includes(Number(windowItem.id)))
            .map(windowItem => (
              <button
                className="window-choice"
                key={windowItem.id}
                disabled={busy}
                onClick={() => selectWindow(windowItem.id)}
              >
                Window {windowItem.id}
                <small>
                  {windowItem.label.replace(/^Window [123] - /, '')}
                </small>
              </button>
            ))}

          {error && <p className="error" role="alert">{error}</p>}

          {windowsError && (
            <p className="error" role="alert">
              Could not load windows; retrying: {windowsError}
            </p>
          )}

          {windowsLoading && <p>Loading windows…</p>}

          {!windowsLoading && !windowsError && !windows.length && (
            <p>No active Registrar windows available.</p>
          )}

          {accountRole === 'admin' && (
            <button
              className="secondary-action"
              onClick={() => setShowCatalog(true)}
            >
              Manage Registrar services
            </button>
          )}

          <button className="text-button" onClick={logout}>
            Log out
          </button>
        </div>
      </div>
    );
  }

  /* STAFF DASHBOARD */

  const windowDetails = windows.find(
    windowItem => Number(windowItem.id) === Number(selectedWindow)
  );

  const counts = data?.counts || {};
  const waiting = data?.waiting || [];
  const serving = data?.serving;
  const recent = data?.recent || [];

  const locationLabel =
    windowDetails?.label?.replace(/^Window [123] - /, '') ||
    `Window ${selectedWindow}`;

  return (
    <div className="staff-layout staff-refined">
      <aside className="staff-sidebar">
        <div className="staff-side-brand">
          <Logo />
          <span>REGISTRAR</span>
        </div>

        <div className="staff-side-window">
          <small>ASSIGNED WINDOW</small>
          <strong>Window {selectedWindow}</strong>
          <span>{locationLabel}</span>
        </div>

        <nav className="staff-side-nav" aria-label="Staff navigation">
          <button
            type="button"
            className={staffView === 'queue' ? 'active' : ''}
            onClick={() => setStaffView('queue')}
          >
            Queue
          </button>

          <button
            type="button"
            className={staffView === 'history' ? 'active' : ''}
            onClick={() => setStaffView('history')}
          >
            History
          </button>

          {accountRole === 'admin' && (
            <button
              type="button"
              onClick={() => setShowCatalog(true)}
            >
              Services
            </button>
          )}
        </nav>

        <div className="staff-side-footer">
          <button
            type="button"
            onClick={() => {
              setStaffView('queue');
              setSelectedWindow(null);
              sessionStorage.removeItem('staffWindow');
              setData(null);
            }}
          >
            Switch window
          </button>

          <button type="button" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="staff-main">
        {staffView === 'history' ? (
          <QueueHistory
            key={selectedWindow}
            token={token}
            role={accountRole}
            windowId={selectedWindow}
          />
        ) : (
          <>
            <div className="staff-page-heading">
              <div>
                <span className="staff-kicker">LIVE QUEUE</span>
                <h1>Window {selectedWindow}</h1>
                <p>{locationLabel}</p>
              </div>

              <button
                type="button"
                className="staff-outline-button"
                disabled={busy}
                onClick={() => staffReloadRef.current?.()}
              >
                Refresh
              </button>
            </div>

            <div className="staff-meta">
              <span className={`staff-live-dot${error ? ' offline' : ''}`} />

              {error
                ? 'Connection issue'
                : lastUpdated
                  ? `Updated ${new Date(lastUpdated).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}`
                  : 'Loading queue…'}

              <span className="staff-meta-spacer" />
              <span>Cancelled: {counts.cancelled_today || 0}</span>
              <span>No-show: {counts.no_show_today || 0}</span>
            </div>

            {message && <p className="notice" role="status">{message}</p>}
            {error && <p className="error" role="alert">{error}</p>}

            <div className="metrics staff-metrics">
              {[
                ['Waiting', counts.waiting],
                ['Serving', counts.serving],
                ['Completed today', counts.completed_today]
              ].map(([label, value]) => (
                <article key={label}>
                  <small>{label}</small>
                  <strong>{value || 0}</strong>
                </article>
              ))}
            </div>

            <div className="staff-columns">
              <section className="panel staff-waiting-panel">
                <div className="staff-panel-heading">
                  <h2>Waiting list</h2>
                  <span>{waiting.length} tickets</span>
                </div>

                <div className="table-wrap">
                  <table className="staff-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Ticket</th>
                        <th>Level</th>
                        <th>Requester</th>
                        <th>Service</th>
                        <th>Priority</th>
                        <th>Wait</th>
                      </tr>
                    </thead>

                    <tbody>
                      {waiting.map((ticket, index) => (
                        <tr key={ticket.ticketNumber}>
                          <td>{index + 1}</td>
                          <td className="staff-ticket">{ticket.ticketNumber}</td>
                          <td>
                            {labels[ticket.educationLevel] || ticket.educationLevel}
                          </td>
                          <td>
                            {ticket.requesterType === 'guardian' ? 'Guardian' : 'Student'}
                          </td>
                          <td>{ticket.serviceName}</td>
                          <td>
                            {ticket.priorityType}
                            {ticket.priorityReason && (
                              <small className="staff-reason">
                                {ticket.priorityReason}
                              </small>
                            )}
                          </td>
                          <td>
                            {ticket.estimatedWaitMinutes == null
                              ? '—'
                              : ticket.estimatedWaitMinutes === 0
                                ? 'Next'
                                : `~${ticket.estimatedWaitMinutes}m`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {!waiting.length && (
                  <p className="staff-empty">No tickets waiting.</p>
                )}

                <div className="staff-panel-footer">
                  Priority tickets are called first.
                </div>
              </section>

              <section className="panel staff-control-panel">
                <div className="staff-panel-heading">
                  <h2>Now serving</h2>
                </div>

                <div className="staff-serving">
                  <span className="staff-serving-label">
                    WINDOW {selectedWindow}
                  </span>

                  <strong>{serving?.ticketNumber || 'Available'}</strong>

                  {serving?.serviceName && <p>{serving.serviceName}</p>}

                  {serving?.priorityType && (
                    <p>
                      {serving.priorityType}
                      {serving.priorityReason && ` — ${serving.priorityReason}`}
                    </p>
                  )}

                  {!serving && <p>Ready for the next ticket</p>}

                  {serving ? (
                    <div className="window-actions">
                      <button
                        disabled={busy}
                        onClick={() => queueAction('complete')}
                      >
                        Complete
                      </button>

                      <button
                        className="no-show"
                        disabled={busy}
                        onClick={() => queueAction('no-show')}
                      >
                        No-show
                      </button>
                    </div>
                  ) : (
                    <button
                      disabled={busy || waiting.length === 0}
                      onClick={() => queueAction('call')}
                    >
                      Call next
                    </button>
                  )}
                </div>
              </section>
            </div>

            <section className="panel staff-activity-panel">
              <div className="staff-panel-heading">
                <h2>Recent activity</h2>

                <button
                  type="button"
                  className="staff-text-action"
                  onClick={() => setStaffView('history')}
                >
                  View history
                </button>
              </div>

              {recent.length ? (
                <div className="table-wrap">
                  <table className="staff-table">
                    <thead>
                      <tr>
                        <th>Ticket</th>
                        <th>Service</th>
                        <th>Status</th>
                        <th>Time</th>
                      </tr>
                    </thead>

                    <tbody>
                      {recent.slice(0, 5).map(item => (
                        <tr key={item.ticketNumber}>
                          <td className="staff-ticket">{item.ticketNumber}</td>
                          <td>{item.serviceName}</td>
                          <td>
                            {item.status === 'no_show'
                              ? 'No-show'
                              : item.status === 'completed'
                                ? 'Completed'
                                : 'Cancelled'}
                          </td>
                          <td>{shortTime(item.occurredAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="staff-empty">No activity yet today.</p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function App() {
  return location.pathname.startsWith('/staff')
    ? <Staff />
    : <Monitor />;
}

createRoot(document.getElementById('root')).render(<App />);
