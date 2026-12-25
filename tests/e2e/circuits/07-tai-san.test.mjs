// MẠCH 7 — TÀI SẢN: ghi tăng → cấp phát → KÝ BIÊN BẢN (người nhận xác nhận) → kiểm kê → CHỐT ĐỢT.
// Người quản lý tài sản khác người nhận; chỉ người nhận được ký xác nhận biên bản.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

test('MẠCH 7 — Tài sản', async (t) => {
  const am = await E.actor('tp.hcth');            // asset_manager (ghi tăng, cấp phát, kiểm kê)
  const receiver = await E.actor('cntt.mau');     // người nhận (ký biên bản)
  const outsider = await E.actor('cv1.bt');       // không phải quản lý tài sản / không phải người nhận

  const meta = E.must(await am.get('/assets/meta'), 'đọc assets/meta');
  const cat = (meta.categories || [])[0];
  const store = (meta.locations || []).find((l) => l.is_store) || (meta.locations || [])[0];
  const src = (meta.sources || []).find((s) => s.code === 'NSNN') || (meta.sources || [])[0];
  assert.ok(cat && src, 'cần có danh mục và nguồn tài sản (assets/meta)');

  const newAsset = (name) => ({
    name, category_id: cat.id, spec: 'Thong so ky thuat mau', serial_no: `SN-E2E-${Date.now() % 100000}`,
    origin_country: 'Viet Nam', manufacture_year: E.YEAR - 2, purchase_date: E.d(-200), in_use_date: E.d(-190),
    original_cost: 18000000, source_id: src.id, supplier: 'Cong ty mau', voucher_no: 'HD-E2E-1', voucher_date: E.d(-200),
    quantity: 1, location_id: store && store.id, department_id: E.did('HCTH'), note: 'Tai san mau — du lieu gia.',
  });

  let assetId, assetCode, moveId, auditId;

  await t.test('THUẬN: ghi tăng → cấp phát → ký biên bản → kiểm kê → chốt đợt', async () => {
    const a = E.must(await am.post('/assets', newAsset('May vi tinh de ban mau (E2E)')), 'ghi tăng tài sản');
    assetId = a.id; assetCode = a.code || String(a.id);
    assert.ok(assetId);

    const mv = E.must(await am.post('/assets/moves', {
      type: 'allocate', asset_ids: [assetId], move_date: E.d(-1),
      to_user_id: E.uid('cntt.mau'), giver_id: E.uid('tp.hcth'), receiver_id: E.uid('cntt.mau'),
      reason: 'Cap phat phuc vu cong tac (ly do mau).',
    }), 'lập biên bản cấp phát');
    moveId = mv.id; assert.ok(moveId);

    E.must(await receiver.post(`/assets/moves/${moveId}/confirm`, { note: 'Da nhan du (ghi chu mau).' }), 'người nhận ký biên bản');

    const au = E.must(await am.post('/assets/audits', {
      name: 'Dot kiem ke mau (E2E)', audit_date: E.d(0), dept_ids: [E.did('HCTH')], note: 'Kiem ke mau.',
    }), 'lập đợt kiểm kê');
    auditId = au.id; assert.ok(auditId);

    E.must(await am.post(`/assets/audits/${auditId}/scan`, { code: assetCode, result: 'found', counted_qty: 1 }), 'kiểm kê (quét) tài sản');
    E.must(await am.post(`/assets/audits/${auditId}/close`, { conclusion: 'Du so luong (ket luan mau).', force: true }), 'chốt đợt kiểm kê');
  });

  await t.test('CSDL: tài sản, biên bản đã xác nhận, đợt kiểm kê đã chốt', () => {
    const a = E.dbGet('SELECT id, received_confirmed_at FROM ast_assets WHERE id = ?', assetId);
    assert.ok(a, 'phải có bản ghi tài sản');
    const mv = E.dbGet('SELECT status, confirmed_by FROM ast_moves WHERE id = ?', moveId);
    assert.ok(mv && mv.status === 'done', `ast_moves.status = ${mv && mv.status}`);
    assert.equal(Number(mv.confirmed_by), E.uid('cntt.mau'), 'người xác nhận biên bản phải là người nhận');
    const au = E.dbGet('SELECT status FROM ast_audits WHERE id = ?', auditId);
    assert.ok(au && au.status === 'closed', `ast_audits.status = ${au && au.status}`);
  });

  await t.test('NGHỊCH (sai vai): người không phải quản lý tài sản không ghi tăng', async () => {
    const r = await outsider.post('/assets', newAsset('Tai san sai vai (phai bi chan)'));
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ngoài GHI TĂNG ĐƯỢC tài sản (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai vai): người KHÔNG phải người nhận thì không ký xác nhận biên bản', async () => {
    const a = E.must(await am.post('/assets', newAsset('May in mau (E2E) cho ca nghich')), 'ghi tăng tài sản 2');
    const mv = E.must(await am.post('/assets/moves', {
      type: 'allocate', asset_ids: [a.id], move_date: E.d(-1),
      to_user_id: E.uid('cntt.mau'), giver_id: E.uid('tp.hcth'), receiver_id: E.uid('cntt.mau'),
      reason: 'Cap phat (de thu sai vai).',
    }), 'lập biên bản cấp phát 2');
    const r = await outsider.post(`/assets/moves/${mv.id}/confirm`, { note: 'Xac nhan ho (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người KHÔNG phải người nhận XÁC NHẬN ĐƯỢC biên bản (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai thứ tự): xác nhận lại biên bản ĐÃ xác nhận thì bị chặn', async () => {
    const r = await receiver.post(`/assets/moves/${moveId}/confirm`, { note: 'Xac nhan lai (sai thu tu).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `biên bản ĐÃ xác nhận mà xác nhận LẠI ĐƯỢC (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
  });
});
