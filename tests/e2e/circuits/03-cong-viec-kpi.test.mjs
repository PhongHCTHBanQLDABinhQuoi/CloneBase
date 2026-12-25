// MẠCH 3 — CÔNG VIỆC: giao việc → báo cáo kết quả → DUYỆT HOÀN THÀNH KÈM ĐÁNH GIÁ CHẤT LƯỢNG → KPI.
// Người giao khác người làm; đánh giá KPI đi hết chuỗi tự chấm → trưởng phòng → HCTH → giám đốc duyệt.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

const thisMonth = new Date().getMonth() + 1;

test('MẠCH 3 — Công việc → KPI', async (t) => {
  const boss = await E.actor('tp.hcth');          // người giao việc (trưởng phòng)
  const doer = await E.actor('cv1.hcth');         // người làm
  const outsider = await E.actor('cv1.qlct');     // không liên quan (sai vai)
  const hr = await E.actor('tccb.mau');           // kpi.manage
  const director = await E.actor('gd.mau');       // duyệt KPI

  let taskId, evalId;

  await t.test('THUẬN (việc): giao → làm → nộp → duyệt hoàn thành (chất lượng Đạt)', async () => {
    const tk = E.must(await boss.post('/tasks', {
      title: 'Viec kiem thu dau-cuoi (mau)', assignee_id: E.uid('cv1.hcth'),
      description: 'Mo ta mau — du lieu gia.', expected_output: 'Ho so, bao cao theo mau.',
      priority: 'normal', start_date: E.d(-5), due_date: E.d(3), estimated_hours: 8,
      checklist: ['Buoc 1 — thu thap du lieu', 'Buoc 2 — lap ho so'],
    }), 'giao việc');
    taskId = tk.id; assert.ok(taskId);

    await doer.post(`/tasks/${taskId}/start`, {});
    await doer.post(`/tasks/${taskId}/progress`, { progress: 90, note: 'Cap nhat tien do mau.' });
    const sub = E.must(await doer.post(`/tasks/${taskId}/submit`, { result: 'Da hoan thanh theo yeu cau (ket qua mau).', force: true }), 'nộp kết quả');
    assert.ok(/review|submitted|done/i.test(String(sub.status || '')), `sau khi nộp trạng thái = ${JSON.stringify(sub).slice(0, 120)}`);
    E.must(await boss.post(`/tasks/${taskId}/approve`, { quality: 'dat', note: 'Dat yeu cau (duyet mau).' }), 'duyệt hoàn thành');
  });

  await t.test('CSDL: việc đã done, chất lượng Đạt', () => {
    const row = E.dbGet('SELECT status, quality, approved_by FROM tasks WHERE id = ?', taskId);
    assert.ok(row, 'phải có bản ghi việc');
    assert.equal(row.status, 'done', `tasks.status = ${row.status}`);
    assert.equal(row.quality, 'dat', `tasks.quality = ${row.quality}`);
    assert.equal(Number(row.approved_by), E.uid('tp.hcth'), 'người duyệt phải là trưởng phòng');
  });

  await t.test('THUẬN (KPI): lập kỳ → tự chấm → trưởng phòng → HCTH → giám đốc duyệt', async () => {
    let pid;
    const mk = await hr.post('/kpi/periods', { kind: 'month', year: E.YEAR, month: thisMonth, peer_enabled: false, note: 'Ky KPI mau.' });
    if (mk.status < 400) pid = mk.data.id;
    else {
      const list = (await hr.get('/kpi/periods')).data;
      const rows = Array.isArray(list) ? list : (list.rows || list.items || []);
      const f = rows.find((x) => x.year === E.YEAR && x.month === thisMonth) || rows[0];
      assert.ok(f, `không lập và không tìm thấy kỳ KPI: ${E.msgOf(mk)}`);
      pid = f.id;
    }
    const det = E.must(await hr.get(`/kpi/periods/${pid}`), 'đọc kỳ KPI');
    const rows = det.rows || det.items || [];
    assert.ok(rows.length, 'kỳ KPI phải sinh ít nhất một phiếu');
    const row = rows.find((x) => x.user_id === E.uid('cv1.hcth')) || rows[0];
    evalId = row.id;

    const form = E.must(await doer.get(`/kpi/evaluations/${evalId}`), 'đọc phiếu KPI');
    const criteria = (form.form && form.form.criteria) || [];
    const scores = Object.fromEntries(criteria.map((c) => [c.key, c.type === 'level' ? (c.levels && c.levels[0] && c.levels[0].value) : c.max]));
    E.must(await doer.post(`/kpi/evaluations/${evalId}/submit`, { scores, report: 'Bao cao tu danh gia mau.' }), 'tự chấm');
    E.must(await boss.post(`/kpi/evaluations/${evalId}/forward`, { scores, comment: 'Truong phong nhan xet (mau).' }), 'trưởng phòng chuyển');
    E.must(await hr.post(`/kpi/evaluations/${evalId}/forward`, {}), 'HCTH chuyển');
    E.must(await director.post(`/kpi/evaluations/${evalId}/approve`, {}), 'giám đốc duyệt');
  });

  await t.test('CSDL: phiếu KPI đã duyệt', () => {
    const row = E.dbGet('SELECT status FROM kpi_evaluations WHERE id = ?', evalId);
    assert.ok(row && row.status === 'approved', `kpi_evaluations.status = ${row && row.status}`);
  });

  await t.test('NGHỊCH (sai vai): người làm không tự duyệt hoàn thành việc của mình', async () => {
    const tk = E.must(await boss.post('/tasks', { title: 'Viec tu duyet (phai bi chan)', assignee_id: E.uid('cv1.hcth'), priority: 'normal', due_date: E.d(3) }), 'giao việc');
    await doer.post(`/tasks/${tk.id}/start`, {});
    await doer.post(`/tasks/${tk.id}/submit`, { result: 'Xong (mau).', force: true });
    const r = await doer.post(`/tasks/${tk.id}/approve`, { quality: 'dat', note: 'Tu duyet (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người làm TỰ DUYỆT hoàn thành việc của mình (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai thứ tự): duyệt hoàn thành khi việc CHƯA nộp thì bị chặn', async () => {
    const tk = E.must(await boss.post('/tasks', { title: 'Viec chua nop (phai bi chan duyet)', assignee_id: E.uid('cv1.hcth'), priority: 'normal', due_date: E.d(3) }), 'giao việc');
    await doer.post(`/tasks/${tk.id}/start`, {});   // mới 'doing', chưa 'review'
    const r = await boss.post(`/tasks/${tk.id}/approve`, { quality: 'dat', note: 'Duyet som (sai thu tu).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `việc CHƯA NỘP mà DUYỆT ĐƯỢC (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
  });
});
