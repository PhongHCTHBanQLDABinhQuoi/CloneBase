# chay-wave8.ps1 - Mo 3 terminal backend tu chay WAVE 8.2 (CloneBase).
# HOAN THIEN 3 module thap nhat vs Node: news (~25%) + workflow (~35%) + admin (~45%).
# HCTH da chot "lam full toi khi 29 module du nhu Base + Lark". Dot 8.1 (Nen) DA XONG & LIVE.
# Ca 3 build nang => gian cach 45s de khong no RAM.
#
# Chay:  powershell -ExecutionPolicy Bypass -File "D:\code banqlda\CloneBase\platform-rust\scripts\chay-wave8.ps1"

$ErrorActionPreference = "Continue"
$repo   = "D:\code banqlda\CloneBase"
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"

if (-not (Test-Path $claude)) { Write-Host "KHONG tim thay claude.exe tai $claude"; exit 1 }

Write-Host "Fetch origin de tao worktree moi (origin/main da co 8.1)..."
git -C $repo fetch origin 2>$null

$lanes = @(
  @{ key = "news";     branch = "module/news-full";     path = "clonebase-news";     port = 8091 },
  @{ key = "workflow"; branch = "module/workflow-full"; path = "clonebase-workflow"; port = 8092 },
  @{ key = "admin";    branch = "module/admin-full";    path = "clonebase-admin";    port = 8093 }
)

# Bai hoc WAVE 7: worker Stop-Process platform-web -> giet gateway live cua Nen. Cam tuyet doi.
$safe = "BUILD AN TOAN GATEWAY LIVE (BAT BUOC): Nen dang chay gateway live cong 8080 dung target/debug CHUNG. TUYET DOI KHONG 'Get-Process -Name platform-web | Stop-Process' (giet gateway live cua Nen). Build + test tren TARGET & CONG RIENG: dat `$env:CARGO_TARGET_DIR='$($repo.Replace('CloneBase',''))clonebase-<m>\target-<m>'` roi `.\build.ps1 build -p platform-web`; chay thu voi `$env:BIND_ADDR='127.0.0.1:<port rieng cua lane>'` + `$env:DATABASE_URL='sqlite:' + ban sao app.db` + `$env:NODE_UPSTREAM=''`. KHONG ghi test len data/app.db that."

$common = "Module nay DA trong PORTED_MODULES (da BAT). Viec 8.2 = BO SUNG tinh nang cho dat ~100 phan tram so voi Node (KHONG sao chep tinh nang Base OOS). Them route native NGAY TRONG routes_with() cua chinh module (+ migration moi neu can bang, EP LF, TEST-APPLY tren BAN SAO app.db, BUMP comment migrate.rs). Dung crate::docgen (xlsx_bytes/read_xlsx) cho xuat/nhap Excel. Khuon mau + bay: BAT-DAU-CHO-AI.md muc 5 (route tinh TRUOC {id}, du PUT/DELETE; int4->i32; SQL dong boc sqlx::AssertSqlSafe; axum {id} thieu phuong thuc -> 405 khong roi proxy). KHONG sua main.rs/.env/PORTED_MODULES (Nen so huu); neu phai go route proxy o main.rs hoac can crate moi (docx/pdf) thi ghi vao HANG-DOI muc WAVE 8.2 + bao Nen (phien Clone Base). GATE: tests/contract/<m> qua cong + node platform-rust/scripts/kiem-tuyen-gateway.mjs <m> sach (hoac giam ro so route con proxy). Dat thi ghi 'GATE <m>-full dat' vao HANG-DOI + bao Nen. Rebase origin/main truoc (da co 8.1). Build bang PowerShell (KHONG Bash|tail; build.ps1 bao exit 0 ca khi loi -> phai grep log tim 'error'/'could not compile' + kiem mtime binary). Chay lien tuc toi het usage; vuong 1 muc thi ghi [~ treo: ly do] sang muc ke."

$prompts = @{
  news = "Ban la phien Lane Module 'news' (Bang tin noi bo = Base Inside) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 8.2' hang news + khao sat platform-rust/docs/song-song/doi-chieu-base-C-office.md muc news (Rust ~25 phan tram). Rust hien co: bai viet + chuyen muc + like/doc/thung-rac. CAN THEM (doi chieu Node server/modules/news): kenh (channels), binh chon (polls), su kien (events), kiem duyet (moderation/duyet bai), trang cong ty + gia tri cot loi/CEO letter, Q&A + diem/bang xep hang, KHO TRI THUC (news_kb - wiki/thu vien), phan quyen xem theo kenh/phong, bao cao + xuat. Uu tien: chuyen cac route news con proxy sang native theo thu tu kho->de. " + $safe + " " + $common
  workflow = "Ban la phien Lane Module 'workflow' (Quy trinh = Base Workflow) cua CloneBase. Doc HANG-DOI.md muc 'WAVE 8.2' hang workflow + khao sat doi-chieu-base-B-work.md muc workflow (Rust ~35 phan tram - THAP, con proxy nhieu). Rust hien co: khung quy trinh (templates CRUD) + vong doi nhiem vu (forward/complete/fail/back/cancel/reassign). CAN THEM (doi chieu Node server/modules/workflow): sua nhiem vu (jobs/{id} PUT), checklist, link sang Request/Wework, eSign, luu tru + auto-archive, tags & followers, mau in, nhap Excel (dung docgen::read_xlsx), toan bo bao cao/thong ke. " + $safe + " " + $common
  admin = "Ban la phien Lane Module 'admin' (Quan tri = Base Account + nen tang) cua CloneBase. Doc HANG-DOI.md muc 'WAVE 8.2' hang admin + khao sat doi-chieu-base-D-nentang.md muc admin (Rust ~45 phan tram). Rust hien co: users CRUD/import/reset-pw/status/2fa, roles list/create, holidays, audit, login-history, sessions. CAN THEM (doi chieu Node server/modules/admin, catch-all /api/admin/{*rest} dang proxy): email SMTP, backup, API token/webhook, service account, ban giao (handover), usage, logo; roles update/delete; departments/positions sua/xoa. GIU RBAC NGHIEM: admin '*' KHONG vuot quyen thuc the da dang ky (kiem quyen 2 lop); KHONG commit secret/token/mat khau - cau hinh SMTP luu o bang settings, KHONG hardcode; token API sinh ra chi hien 1 lan, luu hash. " + $safe + " " + $common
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
  $inner = "Set-Location `"$path`"; Write-Host '=== WAVE8.2 lane: $($l.key) (cong thu $($l.port)) ==='; & `"$claude`" --dangerously-skip-permissions `"$prompt`""
  $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($inner))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-EncodedCommand", $enc)
  $opened++
  Start-Sleep -Seconds 45
}

Write-Host ""
Write-Host "Da mo $opened terminal WAVE 8.2 (news/workflow/admin). Xong lane nao, phien do push nhanh + bao Nen gop."
Write-Host "RANG BUOC: KHONG giet platform-web (gateway live 8080) - build tren target/cong rieng. Giu RBAC 2 lop. KHONG secret len Git."
