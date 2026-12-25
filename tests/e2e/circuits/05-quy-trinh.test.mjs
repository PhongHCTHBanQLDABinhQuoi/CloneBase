// MẠCH 5 — QUY TRÌNH: tạo phiếu → chuyển tiếp qua các bước ĐÚNG người → BƯỚC CUỐI dùng /complete → hoàn tất.
// Người chuyển mỗi bước là NGƯỜI ĐANG XỬ LÝ của bước đó (không phải người lập phiếu khi đã sang bước khác).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

async function holderClient(assigneeId, fallback) {
  const un = E.usernameOf(assigneeId) || fallback;
  return un ? E.actor(un) : null;
}

test('MẠCH 5 — Quy trình → /complete', async (t) => {
  const creator = await E.actor('cv1.hcth');
  const outsider = await E.actor('cv1.qlct');     // không phải người xử lý bước (sai vai)

  let tpl, full;
  {
    let tpls = (await creator.get('/workflow/templates?lite=1')).data;
    tpls = Array.isArray(tpls) ? tpls : (tpls.rows || tpls.items || []);
    tpl = tpls.find((x) => x.can_create !== false) || tpls[0];
    assert.ok(tpl, 'cần ít nhất một mẫu quy trình dùng được');
    full = (await creator.get(`/workflow/templates/${tpl.id}`)).data || {};
  }
  const mkJob = async (title) => E.must(await creator.post('/workflow/jobs', {
    template_id: tpl.id, title, description: 'Ho so mau — du lieu gia.',
    data: E.fillFields((full.fields || []).filter((f) => !f.stage_key || f.io !== 'output'), { creatorId: creator.id, seq: 1 }),
  }), 'tạo phiếu quy trình');

  let jobId;

  await t.test('THUẬN: chuyển tiếp đúng người, bước cuối /complete', async () => {
    jobId = (await mkJob('Ho so quy trinh kiem thu dau-cuoi')).id;
    assert.ok(jobId);
    let finished = false;
    for (let s = 0; s < 10 && !finished; s++) {
      const det = (await creator.get(`/workflow/jobs/${jobId}`)).data || {};
      const hc = await holderClient(det.assignee_id, 'cv1.hcth');
      assert.ok(hc, `không xác định được người đang xử lý bước (assignee_id=${det.assignee_id})`);
      for (const c of det.checklist || []) if (!c.done) await hc.put(`/workflow/jobs/${jobId}/checklist/${c.id}`, { done: true });
      const isFinal = !det.next_step || (det.current_step && det.current_step.is_final);
      let r = await hc.post(`/workflow/jobs/${jobId}/${isFinal ? 'complete' : 'forward'}`, { note: `${isFinal ? 'Hoan tat' : 'Chuyen buoc'} (mau ${s + 1}).` });
      if (r.status >= 400 && !isFinal && /bước cuối|kết thúc/i.test(JSON.stringify(r.data))) {
        r = await hc.post(`/workflow/jobs/${jobId}/complete`, { note: 'Hoan tat (mau).' });
        finished = true;
      } else if (isFinal) finished = r.status < 400 ? true : finished;
      E.must(r, `chuyển/hoàn tất bước ${s + 1}`);
      if (isFinal) finished = true;
    }
    assert.ok(finished, 'phiếu chưa đi hết tới bước /complete');
  });

  await t.test('CSDL: phiếu đã hoàn tất', () => {
    const row = E.dbGet('SELECT status FROM wf_jobs WHERE id = ?', jobId);
    assert.ok(row && /done|complet/i.test(row.status), `wf_jobs.status = ${row && row.status}`);
  });

  await t.test('NGHỊCH (sai vai): người không xử lý bước thì không chuyển/hoàn tất', async () => {
    const j = await mkJob('Ho so de thu sai vai');
    const r = await outsider.post(`/workflow/jobs/${j.id}/forward`, { note: 'Chuyen ho (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ngoài CHUYỂN BƯỚC ĐƯỢC phiếu không phải mình xử lý (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai thứ tự): /complete không ở bước cuối (hoặc /forward phiếu đã xong) bị chặn', async () => {
    const j = await mkJob('Ho so de thu /complete sai buoc');
    const det = (await creator.get(`/workflow/jobs/${j.id}`)).data || {};
    const hc = await holderClient(det.assignee_id, 'cv1.hcth');
    const multiStep = !!det.next_step && !(det.current_step && det.current_step.is_final);
    if (multiStep) {
      // Bước đầu KHÔNG phải bước cuối ⇒ /complete phải bị chặn.
      const r = await hc.post(`/workflow/jobs/${j.id}/complete`, { note: 'Hoan tat som (sai thu tu).' });
      const b = E.checkBlocked(r);
      assert.ok(b.blocked, `/complete ở bước KHÔNG PHẢI cuối vẫn chạy (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
      assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
    } else {
      // Mẫu một-bước: hoàn tất xong rồi /forward lại phải bị chặn.
      for (const c of det.checklist || []) if (!c.done) await hc.put(`/workflow/jobs/${j.id}/checklist/${c.id}`, { done: true });
      E.must(await hc.post(`/workflow/jobs/${j.id}/complete`, { note: 'Hoan tat (mau).' }), 'hoàn tất phiếu một-bước');
      const r = await hc.post(`/workflow/jobs/${j.id}/forward`, { note: 'Chuyen tiep phieu da xong (sai thu tu).' });
      const b = E.checkBlocked(r);
      assert.ok(b.blocked, `phiếu ĐÃ XONG mà CHUYỂN TIẾP ĐƯỢC (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
    }
  });
});
