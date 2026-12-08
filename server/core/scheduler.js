'use strict';
/**
 * Bộ lập lịch đơn giản trong tiến trình:
 *  - every(name, ms, fn)        : chạy định kỳ
 *  - daily(name, 'HH:MM', fn)   : chạy mỗi ngày một lần vào giờ chỉ định (ghi nhận lần chạy trong CSDL để không chạy trùng khi khởi động lại)
 */
const { now, today } = require('./http');

function createScheduler({ db }) {
  const jobs = [];
  let timer = null;

  function every(name, ms, fn) { jobs.push({ name, kind: 'every', ms, fn, last: 0 }); }
  function daily(name, hhmm, fn) { jobs.push({ name, kind: 'daily', at: hhmm, fn }); }

  async function runJob(j) {
    try { await j.fn(); } catch (e) { console.error(`[scheduler] Lỗi tác vụ ${j.name}:`, e.message); }
  }

  async function tick() {
    const t = Date.now();
    const hhmm = now().slice(11, 16);
    const d = today();
    for (const j of jobs) {
      if (j.kind === 'every') {
        if (t - j.last >= j.ms) { j.last = t; await runJob(j); }
      } else if (hhmm >= j.at) {
        const key = `job.last.${j.name}`;
        const r = db.get('SELECT value FROM settings WHERE key = ?', key);
        const last = r ? JSON.parse(r.value) : null;
        if (last !== d) {
          db.run(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
                  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, key, JSON.stringify(d), now());
          await runJob(j);
        }
      }
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { tick(); }, 60 * 1000);
    setTimeout(() => tick(), 5000);
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  const list = () => jobs.map((j) => ({ name: j.name, kind: j.kind, at: j.at, ms: j.ms }));

  return { every, daily, start, stop, list, runNow: (name) => { const j = jobs.find((x) => x.name === name); return j ? runJob(j) : null; } };
}

module.exports = { createScheduler };
