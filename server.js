require('dotenv').config();
const express = require('express');
const path = require('path');
const { Pool } = require('pg');
const { randomUUID } = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
// Exp 2 sends its whole session file at the end (~100 KB), over the default 100 KB limit.
// Registered first, so the general parser below skips these requests.
app.use('/api/exp2', express.json({ limit: '5mb' }));
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

// Cyclic Latin square — 4 sequences over 4 block indices [PP=0, PN=1, NP=2, NN=3]
const SEQUENCES = [
  [0, 1, 2, 3],
  [1, 2, 3, 0],
  [2, 3, 0, 1],
  [3, 0, 1, 2],
];

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sequences (
      sequence_id   INTEGER PRIMARY KEY,
      block_order   TEXT    NOT NULL,
      completed     INTEGER DEFAULT 0
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS subjects (
      pid                   TEXT PRIMARY KEY,
      prolific_id           TEXT,
      study_id              TEXT,
      session_id            TEXT,
      sequence_id           INTEGER,
      block_order           TEXT,
      state                 TEXT    DEFAULT 'started',
      started_at            TIMESTAMPTZ DEFAULT NOW(),
      completed_at          TIMESTAMPTZ,
      total_time_ms         INTEGER,
      attn_fail_count       INTEGER DEFAULT 0,
      pred_correct          INTEGER DEFAULT 0,
      pred_total            INTEGER DEFAULT 0,
      critical_pred_correct INTEGER DEFAULT 0,
      critical_pred_total   INTEGER DEFAULT 0
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS trials (
      id               SERIAL PRIMARY KEY,
      pid              TEXT,
      block_num        INTEGER,
      block_condition  TEXT,
      trial_num        INTEGER,
      trial_type       TEXT,
      machine_slot     TEXT,
      element_role     TEXT,
      element_id       TEXT,
      display_label    TEXT,
      correct_answer   TEXT,
      response_raw     TEXT,
      response_coded   INTEGER,
      correct          BOOLEAN,
      critical         BOOLEAN DEFAULT FALSE,
      rt_ms            INTEGER,
      first_response_ms INTEGER
    );
  `);

  await pool.query(`ALTER TABLE trials ADD COLUMN IF NOT EXISTS hover_log TEXT`);
  await pool.query(`ALTER TABLE subjects ADD COLUMN IF NOT EXISTS mode TEXT`);
  await pool.query(`ALTER TABLE subjects ADD COLUMN IF NOT EXISTS reflection TEXT`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS element_mappings (
      pid             TEXT,
      block_num       INTEGER,
      block_condition TEXT,
      element_role    TEXT,
      element_id      TEXT,
      display_label   TEXT,
      major_class     TEXT,
      minor_variant   INTEGER,
      PRIMARY KEY (pid, block_num, element_role)
    );
  `);

  // Seed sequences table on first run
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM sequences');
  if (parseInt(rows[0].n, 10) === 0) {
    for (let i = 0; i < SEQUENCES.length; i++) {
      await pool.query(
        'INSERT INTO sequences (sequence_id, block_order) VALUES ($1, $2)',
        [i, SEQUENCES[i].join(',')]
      );
    }
    console.log('*** Sequences seeded');
  }
}

/* ─── Routes ─────────────────────────────────────────────────────────────── */

app.get('/paid', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'paid.html')));

// Called at the very start of an experiment session
app.post('/api/start', async (req, res) => {
  const client = await pool.connect();
  try {
    const { prolific, mode } = req.body;

    await client.query('BEGIN');

    // Fully serialize /api/start with a single advisory lock (auto-released at
    // COMMIT/ROLLBACK) so concurrent requests are strictly single-file, each
    // seeing every previously-committed assignment before deciding its own.
    //
    // A row-level "FOR UPDATE ... ORDER BY load" was tried first and rejected:
    // (1) locking rows in an order that depends on live, changing data means two
    //     concurrent transactions can lock the 4 rows in different orders and
    //     deadlock; and (2) under READ COMMITTED, a statement that blocks
    //     mid-execution waiting for a locked row only gets a fresh look at THAT
    //     row once unblocked — any other data joined into the same statement
    //     (like our in-flight count) still reflects the snapshot from when the
    //     statement started waiting, not from when it actually got the lock. A
    //     request queued behind several others could still end up deciding off
    //     stale in-flight counts despite being technically serialized.
    //
    // Locking first with no attached data, then issuing a brand-new SELECT only
    // after the lock is held, avoids both: the load query is a fresh statement
    // that starts (and takes its snapshot) after we already have exclusive
    // access, so it's always current. This makes a burst of N simultaneous
    // requests split as evenly as the greedy minimum-load rule allows — e.g.
    // 8 arriving at once from a balanced state divides exactly 2/2/2/2.
    await client.query('SELECT pg_advisory_xact_lock(1)');

    // Pick sequence with the fewest (completed + in-flight) subjects, ties broken
    // randomly. In-flight = started but not yet completed/terminated, capped to
    // the last 60 minutes so an abandoned tab doesn't permanently skew balancing.
    const { rows } = await client.query(`
      SELECT s.sequence_id, s.block_order,
             s.completed + COALESCE(inflight.n, 0) AS load
      FROM sequences s
      LEFT JOIN (
        SELECT sequence_id, count(*) AS n
        FROM subjects
        WHERE state = 'started' AND started_at > NOW() - INTERVAL '60 minutes'
        GROUP BY sequence_id
      ) inflight ON inflight.sequence_id = s.sequence_id
    `);
    const minLoad    = Math.min(...rows.map(r => parseInt(r.load, 10)));
    const candidates = rows.filter(r => parseInt(r.load, 10) === minLoad);
    const chosen      = candidates[Math.floor(Math.random() * candidates.length)];
    const blockOrder   = chosen.block_order.split(',').map(Number);

    const pid = req.body.forcedPid ? String(req.body.forcedPid).slice(0, 64) : randomUUID();

    await client.query(
      `INSERT INTO subjects
         (pid, prolific_id, study_id, session_id, sequence_id, block_order, mode, state, started_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'started', NOW())`,
      [
        pid,
        prolific?.PROLIFIC_PID ?? null,
        prolific?.STUDY_ID     ?? null,
        prolific?.SESSION_ID   ?? null,
        chosen.sequence_id,
        chosen.block_order,
        mode ?? 'credit',
      ]
    );

    await client.query('COMMIT');

    console.log(`*** pid=${pid} seq=${chosen.sequence_id} order=${chosen.block_order}`);
    res.json({ pid, sequenceId: chosen.sequence_id, blockOrder });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('*** /api/start error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Called once per trial (all types: observation, attentionCheck, prediction)
app.post('/api/trial', async (req, res) => {
  try {
    const t = req.body;

    await pool.query(
      `INSERT INTO trials
         (pid, block_num, block_condition, trial_num, trial_type, machine_slot,
          element_role, element_id, display_label, correct_answer,
          response_raw, response_coded, correct, critical, rt_ms, first_response_ms, hover_log)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        t.pid, t.blockNum, t.blockCondition, t.trialNum, t.trialType, t.machineSlot,
        t.elementRole, t.elementId, t.displayLabel, t.correctAnswer,
        t.responseRaw, t.responseCoded ?? null, t.correct ?? null,
        t.critical ?? false, t.rtMs ?? null, t.firstResponseMs ?? null,
        t.hoverLog ?? null,
      ]
    );

    // Update running subject summary counters
    if (t.trialType === 'attentionCheck' && t.correct === false) {
      await pool.query(
        'UPDATE subjects SET attn_fail_count = attn_fail_count + 1 WHERE pid = $1',
        [t.pid]
      );
    } else if (t.trialType === 'prediction' && t.blockNum != null) {
      const inc = ['pred_total = pred_total + 1'];
      if (t.correct)   inc.push('pred_correct = pred_correct + 1');
      if (t.critical) {
        inc.push('critical_pred_total = critical_pred_total + 1');
        if (t.correct) inc.push('critical_pred_correct = critical_pred_correct + 1');
      }
      await pool.query(
        `UPDATE subjects SET ${inc.join(', ')} WHERE pid = $1`,
        [t.pid]
      );
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/trial error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Called once per block start — records the full role→element→label mapping
app.post('/api/element-mapping', async (req, res) => {
  try {
    const { pid, blockNum, blockCondition, mappings } = req.body;
    for (const m of mappings) {
      await pool.query(
        `INSERT INTO element_mappings
           (pid, block_num, block_condition, element_role, element_id, display_label, major_class, minor_variant)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (pid, block_num, element_role) DO NOTHING`,
        [pid, blockNum, blockCondition, m.role, m.elementId, m.displayLabel, m.majorClass, m.minorVariant]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/element-mapping error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reflection', async (req, res) => {
  try {
    const { pid, reflection } = req.body;
    await pool.query(
      'UPDATE subjects SET reflection = $1 WHERE pid = $2',
      [reflection ?? '', pid]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/reflection error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Called when the experiment ends (normally or via attention-fail termination)
app.post('/api/complete', async (req, res) => {
  try {
    const { pid, totalTimeMs, terminated } = req.body;
    const state = terminated ? 'terminated' : 'completed';

    await pool.query(
      `UPDATE subjects SET state = $1, completed_at = NOW(), total_time_ms = $2 WHERE pid = $3`,
      [state, totalTimeMs ?? null, pid]
    );

    if (!terminated) {
      const { rows } = await pool.query(
        'SELECT sequence_id FROM subjects WHERE pid = $1',
        [pid]
      );
      if (rows.length > 0) {
        await pool.query(
          'UPDATE sequences SET completed = completed + 1 WHERE sequence_id = $1',
          [rows[0].sequence_id]
        );
      }
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/complete error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─── Exp 2 ────────────────────────────────────────────────────────────────
   Exp 2 (exp2.html; user, 2026-12-22) keeps its own tables, in the form of Exp 1's,
   so nothing here touches Exp 1's rows or its sequence balancing. Added: the
   Workbench after every screen (every box and element with its position, so the
   distance between box centres can be worked out), the Workbench action log, the
   reflection after each part, and the whole session file at the end. Test mode
   (?test=1) never calls these. */

async function initExp2DB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS exp2_subjects (
      pid                   TEXT PRIMARY KEY,
      prolific_id           TEXT,
      study_id              TEXT,
      session_id            TEXT,
      mode                  TEXT,
      config                TEXT,
      block_order           TEXT,
      state                 TEXT    DEFAULT 'started',
      started_at            TIMESTAMPTZ DEFAULT NOW(),
      completed_at          TIMESTAMPTZ,
      debriefed_at          TIMESTAMPTZ,
      total_time_ms         INTEGER,
      attn_fail_count       INTEGER DEFAULT 0,
      pred_correct          INTEGER DEFAULT 0,
      pred_total            INTEGER DEFAULT 0,
      critical_pred_correct INTEGER DEFAULT 0,
      critical_pred_total   INTEGER DEFAULT 0,
      bonus_min_correct     INTEGER,
      bonus_earned          BOOLEAN,
      reflection_1          TEXT,
      reflection_2          TEXT,
      user_agent            TEXT,
      viewport              TEXT,
      workbench_events      JSONB
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS exp2_trials (
      id                SERIAL PRIMARY KEY,
      pid               TEXT,
      block_num         INTEGER,
      block_condition   TEXT,
      phase             TEXT,
      trial_num         INTEGER,
      trial_type        TEXT,
      segment           TEXT,
      test_type         TEXT,
      machine_slot      TEXT,
      element_role      TEXT,
      element_id        TEXT,
      display_label     TEXT,
      elements          JSONB,
      correct_answer    TEXT,
      response_raw      TEXT,
      response_coded    INTEGER,
      correct           BOOLEAN,
      critical          BOOLEAN DEFAULT FALSE,
      model             TEXT,
      model_local_neg   TEXT,
      model_larger_gives_way TEXT,
      rt_ms             INTEGER,
      first_response_ms INTEGER,
      hover_log         TEXT,
      workbench         JSONB,
      workbench_opened  BOOLEAN,
      workbench_open_ms INTEGER,
      entry             JSONB,
      logged_at         TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  // Added 2026-12-22 (user: was the Workbench open while answering?); for tables made before.
  await pool.query(`ALTER TABLE exp2_trials ADD COLUMN IF NOT EXISTS workbench_opened BOOLEAN`);
  await pool.query(`ALTER TABLE exp2_trials ADD COLUMN IF NOT EXISTS workbench_open_ms INTEGER`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS exp2_element_mappings (
      pid             TEXT,
      block_num       INTEGER,
      block_condition TEXT,
      element_role    TEXT,
      element_id      TEXT,
      display_label   TEXT,
      major_class     TEXT,
      minor_variant   INTEGER,
      PRIMARY KEY (pid, block_num, element_role)
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS exp2_sessions (
      pid      TEXT PRIMARY KEY,
      saved_at TIMESTAMPTZ DEFAULT NOW(),
      session  JSONB
    );
  `);
}

const str = (v, n = 200) => (v == null ? null : String(v).slice(0, n));
const int = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v)) : null);
const json = (v) => (v == null ? null : JSON.stringify(v));

app.post('/api/exp2/start', async (req, res) => {
  try {
    const { prolific, mode, config, forcedPid, blockOrder, userAgent, viewport } = req.body;
    const pid = forcedPid ? str(forcedPid, 64) : randomUUID();
    await pool.query(
      `INSERT INTO exp2_subjects
         (pid, prolific_id, study_id, session_id, mode, config, block_order, user_agent, viewport, state, started_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'started',NOW())`,
      [pid, str(prolific?.PROLIFIC_PID), str(prolific?.STUDY_ID), str(prolific?.SESSION_ID),
       str(mode ?? 'paid'), str(config), str(blockOrder), str(userAgent, 400), str(viewport)]
    );
    console.log(`*** exp2 pid=${pid} config=${config}`);
    res.json({ pid });
  } catch (err) {
    console.error('*** /api/exp2/start error:', err);
    res.status(500).json({ error: err.message });
  }
});

// One row per logged screen (observations, predictions, outcomes, attention checks and
// their retries, the practice's tour), with the Workbench right after it.
app.post('/api/exp2/trial', async (req, res) => {
  try {
    const t = req.body;
    if (!t.pid) return res.status(400).json({ error: 'pid missing' });
    await pool.query(
      `INSERT INTO exp2_trials
         (pid, block_num, block_condition, phase, trial_num, trial_type, segment, test_type,
          machine_slot, element_role, element_id, display_label, elements, correct_answer,
          response_raw, response_coded, correct, critical, model, model_local_neg,
          model_larger_gives_way, rt_ms, first_response_ms, hover_log, workbench,
          workbench_opened, workbench_open_ms, entry)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
      [
        str(t.pid, 64), int(t.blockNum), str(t.blockCondition), str(t.phase), int(t.trialNum),
        str(t.trialType), str(t.segment), str(t.testType), str(t.machineSlot), str(t.elementRole),
        str(t.elementId), str(t.displayLabel), json(t.elements), str(t.correctAnswer),
        str(t.responseRaw), int(t.responseCoded), typeof t.correct === 'boolean' ? t.correct : null,
        Boolean(t.critical), str(t.model), str(t.modelLocalNeg), str(t.modelLargerGivesWay),
        int(t.rtMs), int(t.firstResponseMs), t.hoverLog == null ? null : String(t.hoverLog),
        json(t.workbench), typeof t.workbenchOpened === 'boolean' ? t.workbenchOpened : null,
        int(t.workbenchOpenMs), json(t.entry),
      ]
    );
    // Running totals, main task only (the practice never counts).
    if (t.phase === 'main' && t.trialType === 'attention_check' && t.correct === false) {
      await pool.query('UPDATE exp2_subjects SET attn_fail_count = attn_fail_count + 1 WHERE pid = $1', [t.pid]);
    } else if (t.phase === 'main' && t.trialType === 'probe') {
      const inc = ['pred_total = pred_total + 1'];
      if (t.correct) inc.push('pred_correct = pred_correct + 1');
      if (t.critical) {
        inc.push('critical_pred_total = critical_pred_total + 1');
        if (t.correct) inc.push('critical_pred_correct = critical_pred_correct + 1');
      }
      await pool.query(`UPDATE exp2_subjects SET ${inc.join(', ')} WHERE pid = $1`, [t.pid]);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/exp2/trial error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Every block's role -> element -> letter, the practice's as block 0.
app.post('/api/exp2/element-mapping', async (req, res) => {
  try {
    const { pid, blockNum, blockCondition, mappings } = req.body;
    for (const m of mappings ?? []) {
      await pool.query(
        `INSERT INTO exp2_element_mappings
           (pid, block_num, block_condition, element_role, element_id, display_label, major_class, minor_variant)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (pid, block_num, element_role) DO NOTHING`,
        [str(pid, 64), int(blockNum), str(blockCondition), str(m.role), str(m.elementId),
         str(m.displayLabel), str(m.majorClass), int(m.minorVariant)]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/exp2/element-mapping error:', err);
    res.status(500).json({ error: err.message });
  }
});

// The question after each part: part 1 or 2.
app.post('/api/exp2/reflection', async (req, res) => {
  try {
    const { pid, part, reflection } = req.body;
    const column = { 1: 'reflection_1', 2: 'reflection_2' }[int(part)];
    if (!column) return res.status(400).json({ error: 'part must be 1 or 2' });
    await pool.query(`UPDATE exp2_subjects SET ${column} = $1 WHERE pid = $2`, [str(reflection ?? '', 20000), str(pid, 64)]);
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/exp2/reflection error:', err);
    res.status(500).json({ error: err.message });
  }
});

// The end of the session (normally, or ended early by attention checks): the bonus, the
// Workbench action log, and the whole session file.
app.post('/api/exp2/complete', async (req, res) => {
  try {
    const { pid, totalTimeMs, terminated, bonus, workbenchEvents, session } = req.body;
    await pool.query(
      `UPDATE exp2_subjects
         SET state = $1, completed_at = NOW(), total_time_ms = $2, bonus_min_correct = $3,
             bonus_earned = $4, workbench_events = $5
       WHERE pid = $6`,
      [terminated ? 'terminated' : 'completed', int(totalTimeMs), int(bonus?.minCorrect),
       typeof bonus?.earned === 'boolean' ? bonus.earned : null, json(workbenchEvents), str(pid, 64)]
    );
    if (session) {
      await pool.query(
        `INSERT INTO exp2_sessions (pid, saved_at, session) VALUES ($1, NOW(), $2)
         ON CONFLICT (pid) DO UPDATE SET saved_at = NOW(), session = EXCLUDED.session`,
        [str(pid, 64), json(session)]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/exp2/complete error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/exp2/debriefed', async (req, res) => {
  try {
    await pool.query('UPDATE exp2_subjects SET debriefed_at = NOW() WHERE pid = $1', [str(req.body.pid, 64)]);
    res.json({ ok: true });
  } catch (err) {
    console.error('*** /api/exp2/debriefed error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─── Debug endpoints ─────────────────────────────────────────────────────── */

const DEBUG_CSS = `
  <style>
    body { font-family: system-ui, sans-serif; padding: 24px; background: #f5f5f5; }
    h2   { margin: 0 0 12px; font-size: 1.1rem; color: #333; }
    p    { margin: 0 0 16px; font-size: 0.85rem; color: #666; }
    nav  { margin-bottom: 20px; font-size: 0.85rem; }
    nav a { margin-right: 16px; color: #0066cc; text-decoration: none; }
    nav a:hover { text-decoration: underline; }
    table { border-collapse: collapse; background: #fff; font-size: 0.82rem;
            box-shadow: 0 1px 3px rgba(0,0,0,.12); width: 100%; }
    th { background: #222; color: #fff; padding: 7px 10px; text-align: left;
         font-weight: 600; white-space: nowrap; }
    td { padding: 6px 10px; border-bottom: 1px solid #eee; white-space: nowrap; }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: #f0f7ff; }
    .t  { color: #1a7a1a; font-weight: 600; }
    .f  { color: #cc2200; }
    .null { color: #bbb; font-style: italic; }
    .pill { display:inline-block; padding:2px 7px; border-radius:99px; font-size:0.78rem; font-weight:600; }
    .completed  { background:#d4edda; color:#155724; }
    .started    { background:#fff3cd; color:#856404; }
    .terminated { background:#f8d7da; color:#721c24; }
  </style>`;

function htmlPage(title, nav, body) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
    <title>${title}</title>${DEBUG_CSS}</head><body>
    <nav>${nav}</nav><h2>${title}</h2>${body}</html>`;
}

function toTable(rows, fmt = {}) {
  if (!rows.length) return '<p>No rows.</p>';
  const cols = Object.keys(rows[0]);
  const ths = cols.map(c => `<th>${c}</th>`).join('');
  const trs = rows.map(row => {
    const tds = cols.map(c => {
      const v = row[c];
      const render = fmt[c];
      if (render) return `<td>${render(v, row)}</td>`;
      if (v === null || v === undefined) return `<td class="null">—</td>`;
      if (v === true  || v === 't') return `<td class="t">✓</td>`;
      if (v === false || v === 'f') return `<td class="f">✗</td>`;
      return `<td>${String(v)}</td>`;
    }).join('');
    return `<tr>${tds}</tr>`;
  }).join('');
  return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}

const NAV = `
  <a href="/api/debug/sequences">Sequences</a>
  <a href="/api/debug/subjects">Subjects</a>
  <a href="/api/debug/trials/[pid]">Trials (replace [pid])</a>
  <a href="/api/debug/mappings/[pid]">Mappings (replace [pid])</a>`;

app.get('/api/debug/sequences', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM sequences ORDER BY sequence_id');
    const table = toTable(rows, {
      block_order: v => v.split(',').map(i => ['PP','PN','NP','NN'][i]).join(' → '),
    });
    res.send(htmlPage('Sequences', NAV, table));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.get('/api/debug/subjects', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT pid, prolific_id, mode, sequence_id, block_order, state, started_at,
              total_time_ms, attn_fail_count,
              pred_correct || '/' || pred_total AS pred,
              critical_pred_correct || '/' || critical_pred_total AS critical_pred,
              reflection
       FROM subjects ORDER BY started_at DESC LIMIT 50`
    );
    const table = toTable(rows, {
      pid:        v => `<a href="/api/debug/trials/${v}">${v.slice(0,8)}…</a>`,
      block_order: v => v.split(',').map(i => ['PP','PN','NP','NN'][i]).join(' → '),
      state:      v => `<span class="pill ${v}">${v}</span>`,
      started_at: v => new Date(v).toLocaleString(),
      total_time_ms: v => v == null ? '<span class="null">—</span>' : `${Math.round(v/1000)}s`,
    });
    res.send(htmlPage('Subjects (last 50)', NAV, table));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.get('/api/debug/trials/:pid', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT block_num, block_condition, trial_num, trial_type, machine_slot,
              element_role, element_id, display_label, correct_answer,
              response_raw, response_coded, correct, critical, rt_ms, hover_log
       FROM trials WHERE pid = $1 ORDER BY id`,
      [req.params.pid]
    );
    const pid = req.params.pid;
    const extra = `<p>pid: <code>${pid}</code> — <a href="/api/debug/mappings/${pid}">view element mappings</a></p>`;
    res.send(htmlPage(`Trials — ${pid.slice(0,12)}`, NAV, extra + toTable(rows, {
      block_num: v => v == null
        ? `<span class="pill started">training</span>`
        : String(v),
      element_id: v => v == null
        ? '<span class="null">—</span>'
        : `${v} <span class="null">(elem_${v}.png)</span>`,
      rt_ms:     v => v == null ? '<span class="null">—</span>' : `${(v/1000).toFixed(2)}s`,
      hover_log: v => {
        if (v == null) return '<span class="null">—</span>';
        try {
          const arr = JSON.parse(v);
          if (!arr.length) return '<span class="null">—</span>';
          if (typeof arr[0] === 'string') return arr.join(' → ');
          return arr.map(h => `${h.id}(${h.durationMs}ms)`).join(' → ');
        } catch { return v; }
      },
    })));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.get('/api/debug/mappings/:pid', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT block_num, block_condition, element_role, element_id, display_label,
              major_class, minor_variant
       FROM element_mappings WHERE pid = $1 ORDER BY block_num, element_role`,
      [req.params.pid]
    );
    const pid = req.params.pid;
    const extra = `<p>pid: <code>${pid}</code></p>`;
    res.send(htmlPage(`Element Mappings — ${pid.slice(0,12)}`, NAV, extra + toTable(rows)));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Exp 2. These pages need no login, so they leave out Prolific IDs and the free-text
// answers; those are in the database.
const NAV2 = `<a href="/api/debug/exp2/subjects">Exp 2 subjects</a>`;

app.get('/api/debug/exp2/subjects', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT pid, mode, config, state, started_at, total_time_ms, attn_fail_count,
              pred_correct || '/' || pred_total AS pred,
              critical_pred_correct || '/' || critical_pred_total AS critical_pred,
              bonus_earned, debriefed_at IS NOT NULL AS debriefed,
              (SELECT count(*) FROM exp2_trials t WHERE t.pid = s.pid) AS trial_rows,
              (SELECT count(*) FILTER (WHERE workbench_opened) || '/' || count(*) FROM exp2_trials t
                 WHERE t.pid = s.pid AND t.trial_type = 'probe') AS predictions_with_workbench,
              (SELECT workbench FROM exp2_trials t WHERE t.pid = s.pid AND t.block_num > 0
                 ORDER BY id DESC LIMIT 1) AS final_type_table
       FROM exp2_subjects s ORDER BY started_at DESC LIMIT 50`
    );
    res.send(htmlPage('Exp 2 subjects (last 50)', NAV2, WB_CSS + toTable(rows, {
      pid:           v => `<a href="/api/debug/exp2/trials/${encodeURIComponent(v)}">${v.slice(0, 8)}…</a>`,
      state:         v => `<span class="pill ${v}">${v}</span>`,
      started_at:    v => new Date(v).toLocaleString(),
      total_time_ms: v => v == null ? '<span class="null">—</span>' : `${Math.round(v / 1000)}s`,
      final_type_table: v => wbText(v) || '<span class="null">—</span>',
    })));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.get('/api/debug/exp2/trials/:pid', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT block_num, block_condition, trial_num, trial_type, test_type, machine_slot,
              element_role, display_label, correct_answer, response_raw, response_coded,
              correct, critical, rt_ms, workbench_opened, workbench_open_ms, workbench
       FROM exp2_trials WHERE pid = $1 ORDER BY id`,
      [req.params.pid]
    );
    const { rows: maps } = await pool.query(
      'SELECT block_num, element_id, element_role FROM exp2_element_mappings WHERE pid = $1',
      [req.params.pid]
    );
    const pid = req.params.pid.replace(/[<>&"]/g, '');
    // The design's name of an element in a block: eA -> A (the part), pA -> a (the practice).
    const roles = new Map(maps.map(m => [`${m.block_num}|${String(m.element_id).toUpperCase()}`, m.element_role]));
    const nameIn = (block) => (elem) => {
      const role = roles.get(`${block}|${String(elem).toUpperCase()}`);
      return role ? (role[0] === 'p' ? role.slice(1).toLowerCase() : role.slice(1)) : '';
    };
    // The type table at the end of each part: its last row (practice left out: its boxes
    // are the page's, not the participant's).
    const lastOf = new Map();
    rows.forEach(r => { if (r.block_num > 0) lastOf.set(r.block_num, r); });
    const sections = [...lastOf.values()].map(r =>
      wbSection(`Type table at the end of block ${r.block_num} (${r.block_condition})`, r.workbench, nameIn(r.block_num))).join('');
    const shown = rows.map(({ workbench, ...r }) => ({ ...r, type_table: workbench }));
    res.send(htmlPage(`Exp 2 trials — ${pid.slice(0, 12)}`, NAV2, WB_CSS + WB_NOTE + sections + '<h3>Trials</h3>' + toTable(shown, {
      rt_ms: v => v == null ? '<span class="null">—</span>' : `${(v / 1000).toFixed(2)}s`,
      workbench_open_ms: v => v == null ? '<span class="null">—</span>' : `${(v / 1000).toFixed(1)}s`,
      type_table: v => wbText(v) || '<span class="null">—</span>',
    })));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

/* The type table: the Workbench as SortTable.layout() saves it with each trial row ({ open,
   width, view, boxes: [{ id, parent, depth, elements, boxes, x, y, w, h, cx, cy }], elements:
   [{ id, elem, label, box, x, y, w, h, cx, cy }] }, px from the Workbench's top left). */
const escHtml = (v) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** One line: every top-level box as [letters [inner box] ...]. */
function wbText(layout) {
  if (!layout?.boxes?.length) return '';
  const byId = new Map(layout.boxes.map(b => [b.id, b]));
  const show = (b) => `[${[
    ...layout.elements.filter(e => e.box === b.id).map(e => escHtml(e.label)),
    ...(b.boxes ?? []).map(id => byId.get(id)).filter(Boolean).map(show),
  ].join(' ')}]`;
  return layout.boxes.filter(b => b.parent == null).map(show).join(' ');
}

/** The Workbench drawn as laid out, its boxes with positions, and the distances between their centres. */
function wbSection(title, layout, nameOf) {
  const head = `<h3>${escHtml(title)}</h3>`;
  if (!layout?.boxes?.length) return `${head}<p>No boxes.</p>`;
  const all = [...layout.boxes, ...layout.elements];
  const W = Math.max(...all.map(r => r.x + r.w)) + 12, H = Math.max(...all.map(r => r.y + r.h)) + 12;
  const k = Math.min(1, 900 / W);
  const px = (v) => `${(v * k).toFixed(1)}px`;
  const place = (r) => `left:${px(r.x)};top:${px(r.y)};width:${px(r.w)};height:${px(r.h)}`;
  const drawing = `<div class="wb-draw" style="width:${px(W)};height:${px(H)}">`
    + [...layout.boxes].sort((a, b) => a.depth - b.depth)
      .map(b => `<div class="wb-box" style="${place(b)}"><span>${b.id}</span></div>`).join('')
    + layout.elements.map(e => `<div class="wb-el" style="${place(e)}">${escHtml(e.label)}</div>`).join('')
    + '</div>';
  const label = (e) => `${escHtml(e.label)}${nameOf(e.elem) ? ` (${escHtml(nameOf(e.elem))})` : ''}`;
  const boxRows = layout.boxes.map(b => ({
    box: b.id,
    inside_box: b.parent,
    elements: layout.elements.filter(e => e.box === b.id).map(label).join(' ') || null,
    boxes_inside: (b.boxes ?? []).join(' ') || null,
    x: b.x, y: b.y, width: b.w, height: b.h, centre_x: b.cx, centre_y: b.cy,
  }));
  const dist = layout.boxes.length < 2 ? '' : '<h4>Distance between box centres (px)</h4>' + toTable(layout.boxes.map(a => ({
    box: a.id,
    ...Object.fromEntries(layout.boxes.map(b => [`box ${b.id}`, a === b ? '·' : Math.hypot(a.cx - b.cx, a.cy - b.cy).toFixed(1)])),
  })));
  return `${head}<p class="wb-meta">Workbench ${layout.open ? 'open' : 'shut'} when saved; boxes are numbered as in the drawing. `
    + `Letters as the participant saw them, the design's names in brackets.</p>${drawing}`
    + '<h4>Boxes</h4>' + toTable(boxRows) + dist;
}

const WB_NOTE = `<p class="wb-meta">Type table = the Workbench. Each trial row has it as text: [ ] is a box, a box
  inside a box is nested. Every element's own position and centre are in the database (exp2_trials.workbench).</p>`;
const WB_CSS = `<style>
  .wb-meta { max-width: 900px; }
  .wb-draw { position: relative; background: #fff; border: 1px solid #ccc; margin: 8px 0 16px; }
  .wb-box  { position: absolute; box-sizing: border-box; border: 1.5px solid #556; border-radius: 6px; background: rgba(40, 60, 120, .04); }
  .wb-box span { position: absolute; top: 1px; right: 5px; font-size: 10px; color: #778; }
  .wb-el   { position: absolute; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
             border: 1px solid #99a; border-radius: 8px; background: #f3f5fb; font-weight: 600; font-size: 12px; }
  h3 { margin: 24px 0 8px; font-size: 1rem; } h4 { margin: 14px 0 6px; font-size: .9rem; color: #444; }
</style>`;

/* ─── Start ───────────────────────────────────────────────────────────────── */

app.listen(PORT, async () => {
  console.log(`*** Listening on port ${PORT}`);
  try {
    await initDB();
    console.log('*** Database ready');
  } catch (err) {
    console.error('*** Database init error:', err);
  }
  try {
    await initExp2DB();
    console.log('*** Exp 2 tables ready');
  } catch (err) {
    console.error('*** Exp 2 tables init error:', err);
  }
});
