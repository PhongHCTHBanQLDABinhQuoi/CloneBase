# chay-wave7.ps1 - Mo 4 terminal backend tu chay WAVE 7 (CloneBase) - 4 MODULE PII CUOI.
# citizen + gpmb + ipm + payroll. Ca 4 build nang => gian cach 45s de KHONG no RAM.
# HCTH da DUYET RO mo WAVE 7. RANG BUOC PII nghiem: khong PII that len Git, kiem quyen 2 lop + khoa
# per-object, admin '*' KHONG tu co quyen, KHONG Antigravity.
#
# Chay:  powershell -ExecutionPolicy Bypass -File "D:\code banqlda\CloneBase\platform-rust\scripts\chay-wave7.ps1"

$ErrorActionPreference = "Continue"
$repo   = "D:\code banqlda\CloneBase"
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"

if (-not (Test-Path $claude)) { Write-Host "KHONG tim thay claude.exe tai $claude"; exit 1 }

Write-Host "Fetch origin de tao worktree moi..."
git -C $repo fetch origin 2>$null

# 4 lane PII, ca 4 deu build nang (port backend day du). Gian cach 45s de 4 cargo build khong peak cung luc.
$lanes = @(
  @{ key = "citizen"; branch = "module/citizen"; path = "clonebase-citizen" },
  @{ key = "gpmb";    branch = "module/gpmb";    path = "clonebase-gpmb"    },
  @{ key = "ipm";     branch = "module/ipm";     path = "clonebase-ipm"     },
  @{ key = "payroll"; branch = "module/payroll"; path = "clonebase-payroll" }
)

$pii = "RANG BUOC PII NGHIEM (lenh thuong truc): (1) KHONG commit PII that/dump DB/mat khau len Git/Google/NotebookLM - test CHI dung du lieu tong hop tu sinh; (2) kiem quyen 2 lop (per-request + per-object) nghiem KHONG noi, admin '*' KHONG tu co quyen module nay - phai cap quyen tuong minh, gating truong nhay cam chi nguoi dung quyen, danh sach cong khai phai luoc bo (stripSensitive); (3) KHONG dung Antigravity; (4) ho so dang trinh ky khoa xoa ke ca admin."

$common = "Port theo khuon mau 5 buoc BAT-DAU-CHO-AI.md muc 5: migration (port DDL tu Node, dialect SQLite, EP LF, TEST-APPLY tren BAN SAO app.db bang node -e DatabaseSync TRUOC khi commit, BUMP comment migrate.rs) -> service kiem quyen 2 lop -> dang ky thuc the per-object -> seed_perms -> routes MERGE (khong nest, route tinh TRUOC {id}, du PUT/DELETE; bay: int4->i32, axum {id} thieu phuong thuc -> 405 khong roi proxy; SQL dong boc sqlx::AssertSqlSafe). GATE: tests/contract/<m> 100 phan tram QUA CONG + node platform-rust/scripts/kiem-tuyen-gateway.mjs <m> sach. Dat GATE thi ghi 'GATE <m> dat' vao HANG-DOI + bao Nen (phien Clone Base); KHONG tu sua main.rs/.env/PORTED_MODULES (Nen so huu, Nen gop + bat). Rebase origin/main truoc. Build bang PowerShell (KHONG Bash|tail). Chay lien tuc toi het usage limit; vuong 1 muc thi ghi [~ treo: ly do] sang muc ke. NEU may thieu RAM khi build, cho cac lane khac build xong roi hay build (ghi [~ treo] roi quay lai)."

$prompts = @{
  citizen = "Ban la phien Lane B backend module PII 'citizen' (Tiep cong dan / don thu) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 7' hang citizen. Viec: port server/modules/citizen (48 route, 7 tep: routes/service/docs/public/report/constants/index) sang Rust. Migration 0029_citizen.sql: 8 bang ct_* (ct_schedules, ct_receptions, ct_petitions, ct_petitioners, ct_deliveries, ct_followups, ct_templates, ct_history). Thuc the per-object: ct_petition, ct_reception. PII = nguoi khieu nai/kien nghi (ho ten/CCCD/dia chi/SDT trong ct_petitioners) - gating nghiem. " + $pii + " " + $common
  gpmb    = "Ban la phien Lane B backend module PII 'gpmb' (Giai phong mat bang) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 7' hang gpmb. Viec: port server/modules/gpmb (22 route, 4 tep: routes/service/catalogs/index) sang Rust. Migration 0030_gpmb.sql: 4 bang (gpmb_cases, gpmb_owners, gpmb_case_steps, gpmb_payments). Thuc the per-object: gpmb_case. PII = chu su dung dat (ten/CCCD/thua dat trong gpmb_owners) + SO TIEN BOI THUONG (gpmb_payments) - gating nghiem. " + $pii + " " + $common
  ipm     = "Ban la phien Lane B backend module 'ipm' (Quan ly du an dau tu) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 7' hang ipm. Viec: port server/modules/ipm (63 route, 7 tep: routes-projects/routes-procure/routes-finance/routes-reports/service/catalogs/index) sang Rust. Migration 0031_ipm.sql: 14 bang ipm_* (projects, decisions, legal_items, contractors, contractor_reviews, packages, contracts, contract_amendments, guarantees, disbursements, capital_plans, milestones, progress_log, period_notes). Thuc the per-object: ipm_project, ipm_contract, ipm_package. Nhay cam = hop dong/nha thau/giai ngan/ke hoach von (thuong mai) - gating nghiem. " + $pii + " " + $common
  payroll = "Ban la phien Lane B backend module PII NANG NHAT 'payroll' (Luong) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 7' hang payroll. Viec: port server/modules/payroll (57 route, 10 tep: routes/routes-extra/service/config/formula/presets/sources/tax/words/index) sang Rust. Migration 0032_payroll.sql: 11 bang pr_* (templates, columns, constants, periods, rows, logs, slip_views, inquiries, inquiry_messages, advances, tax_settlements). Thuc the per-object: pr_period, pr_row (phieu luong). PII NANG = luong/thue/tam ung/phieu luong tung nguoi - nguoi thuong CHI xem phieu luong cua chinh minh, admin '*' KHONG tu co quyen xem luong nguoi khac. " + $pii + " " + $common
}

$opened = 0
foreach ($l in $lanes) {
  $path = "D:\code banqlda\$($l.path)"
  if (-not (Test-Path $path)) {
    Write-Host "Tao worktree $path (nhanh $($l.branch))..."
    git -C $repo worktree add $path -b $l.branch origin/main 2>$null
    if (-not (Test-Path $path)) { git -C $repo worktree add $path $l.branch 2>$null }
  }
  if (-not (Test-Path $path)) { Write-Host "BO QUA $($l.key): khong tao duoc worktree $path"; continue }

  $prompt = $prompts[$l.key]
  $inner = "Set-Location `"$path`"; Write-Host '=== WAVE7 PII lane: $($l.key) ==='; & `"$claude`" --dangerously-skip-permissions `"$prompt`""
  $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($inner))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-EncodedCommand", $enc)
  $opened++
  # Ca 4 lane build nang => gian cach 45s de 4 cargo build khong peak cung luc (tranh no RAM nhu WAVE 5).
  Start-Sleep -Seconds 45
}

Write-Host ""
Write-Host "Da mo $opened terminal WAVE 7 (4 module PII cuoi). Xong lane nao, phien do push nhanh + bao Nen gop/bat."
Write-Host "RANG BUOC: khong PII that len Git, kiem quyen 2 lop + khoa per-object, KHONG Antigravity. Dat 29/29 sau wave nay."
