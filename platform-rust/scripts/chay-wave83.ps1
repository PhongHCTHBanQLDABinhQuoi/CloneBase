# chay-wave83.ps1 - Mo 8 terminal backend tu chay WAVE 8.3 (CloneBase).
# Hoan thien 8 module khoang cach lon nhat vs Node, GATE = rust-anything (record Node -> replay Rust -> diff).
# HCTH chot: neu rust-anything on dinh thi giao 8 terminal + kem dung rust-anything. (tasks da chung minh 4/4.)
# 8 build nang => gian cach 60s de khong no RAM.
#
# Chay:  powershell -ExecutionPolicy Bypass -File "D:\code banqlda\CloneBase\platform-rust\scripts\chay-wave83.ps1"

$ErrorActionPreference = "Continue"
$repo   = "D:\code banqlda\CloneBase"
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"
if (-not (Test-Path $claude)) { Write-Host "KHONG tim thay claude.exe tai $claude"; exit 1 }

Write-Host "Fetch origin (da co harness rust-anything + security headers + 8.2)..."
git -C $repo fetch origin 2>$null

$lanes = @(
  @{ key = "booking";  path = "clonebase-booking";  port = 8101 },
  @{ key = "esign";    path = "clonebase-esign";    port = 8102 },
  @{ key = "goals";    path = "clonebase-goals";    port = 8103 },
  @{ key = "requests"; path = "clonebase-requests"; port = 8104 },
  @{ key = "docs";     path = "clonebase-docs";     port = 8105 },
  @{ key = "meetings"; path = "clonebase-meetings"; port = 8106 },
  @{ key = "chat";     path = "clonebase-chat";     port = 8107 },
  @{ key = "tables";   path = "clonebase-tables";   port = 8108 }
)

$safe = "BUILD AN TOAN GATEWAY LIVE (BAT BUOC): Nen chay gateway live cong 8080 dung target/debug CHUNG. TUYET DOI KHONG 'Get-Process -Name platform-web | Stop-Process' (giet gateway live). Build vao TARGET RIENG trong worktree: `$env:CARGO_TARGET_DIR='.\target-<m>'` roi `.\build.ps1 build -p platform-web` (PowerShell; build.ps1 bao exit 0 ca khi loi -> grep log tim 'error'/'could not compile' + kiem mtime binary)."

$common = "Module nay DA trong PORTED_MODULES. Viec 8.3 = native-hoa cac route con proxy + bo sung tinh nang cho dat ~100 phan tram so Node (KHONG sao chep tinh nang Base OOS). Sua NGAY TRONG <m>.rs cua chinh module (+ migration moi .sql neu can bang -> EP LF, TEST-APPLY tren BAN SAO app.db, BUMP comment migrate.rs). Dung crate::docgen (xlsx_bytes/read_xlsx) cho Excel. Khuon mau + bay: BAT-DAU-CHO-AI.md muc 5 (route tinh TRUOC {id}, du PUT/DELETE; int4->i32; SQL dong boc sqlx::AssertSqlSafe; axum {id} thieu phuong thuc -> 405 khong roi proxy). KHONG sua main.rs/.env/PORTED_MODULES (Nen so huu); neu phai go route proxy o main.rs hoac can crate moi (docx/pdf/smtp) -> ghi HANG-DOI muc WAVE 8.3 + bao Nen (phien Clone Base). Rebase origin/main truoc. Chay lien tuc toi het usage; vuong 1 muc -> ghi [~ treo: ly do] sang muc ke."

$gate = "GATE RUST-ANYTHING (BAT BUOC - HCTH yeu cau kem dung rust-anything, tasks da chung minh 4/4): (1) Viet platform-rust/scripts/ra/inputs/<m>.jsonl liet ke cac request chinh cua module - moi dong 1 JSON {method,path,headers,body}; request da-xac-thuc dat header Cookie: qtdh_sid=__TOKEN__ (harness thay token that), POST doi du lieu them X-Requested-With: qtdh. Xem platform-rust/scripts/ra/README.md + inputs/tasks.jsonl lam mau. (2) Sau khi build vao target-<m>, chay TRONG worktree bang POWERSHELL (KHONG bash - Git-bash mangle path lam rust-anything loi os error 183): `$env:RA_EXE='<worktree>\target-<m>\debug\platform-web.exe'; powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 <m>`. (3) Doc rust/app-cases/replay-report.md: moi diff body/status la 1 lo hong parity -> sua trong <m>.rs roi chay lai. MUC TIEU: N/N cases passed. (ETag/Set-Cookie da duoc harness strip - khong lo.) KEM: node platform-rust/scripts/kiem-tuyen-gateway.mjs <m> sach (giam ro so route con proxy). Dat thi ghi 'GATE <m>-83 dat (rust-anything N/N)' vao HANG-DOI muc WAVE 8.3 + commit+push nhanh module/<m>-83 + bao Nen (phien Clone Base) gop."

$gaps = @{
  booking  = "booking (~55 phan tram, doi-chieu-base-C-office.md muc booking). CAN THEM (doi chieu Node server/modules/booking): quy tac dat phong (rules), duyet dat, lich + dat lap (recurring), batch, loai tai nguyen/phong, kiem tra trung lich, thong ke. Route con proxy: /api/booking/rules, /api/booking/bookings/batch."
  esign    = "esign (~58 phan tram, doi-chieu-base-D-nentang.md muc esign). CAN THEM (doi chieu Node server/modules/esign): luong ky nhieu ben tuan tu/song song, vi tri ky tren tai lieu, nhac ky, tu choi ky, bang chung/nhat ky ky, mau van ban ky. (Luu y: tai lieu .docx can crate zip/docx -> neu vuong ghi HANG-DOI + bao Nen.)"
  goals    = "goals (~60 phan tram, doi-chieu-base-B-work.md muc goals). CAN THEM (doi chieu Node server/modules/goals): OKR check-in dinh ky, scoreboard, viewers/followers, cay muc tieu (alignment cha-con), tien do tu key-result, chu ky (cycle). Route con proxy: /api/goals/scoreboard, /export, /import, /import/template."
  requests = "requests (~75 phan tram, doi-chieu-base-B-work.md muc requests). CAN THEM (doi chieu Node server/modules/requests): SLA theo gio, uy quyen (delegation) nguoi duyet, dieu kien buoc dong (conditional step), bo dem so phieu, nhan (labels), mau in Word, lien ket lien module, CSV/thong ke."
  docs     = "docs (~75 phan tram, doi-chieu-base-C-office.md muc docs). CAN THEM (doi chieu Node server/modules/docs - van thu ND30): so cong van den/di day du, trinh ky + phat hanh, luu tru, so hoa, lien thong, tim kiem cong van. (Luu y PII-nhe: van ban noi bo; giu RBAC 2 lop.)"
  meetings = "meetings (~80 phan tram, doi-chieu-base-C-office.md muc meetings). CAN THEM (doi chieu Node server/modules/meetings): series lap (recurring), bien ban (minutes) + ket luan/giao viec, thong ke, phong hop (rooms), moi + phan hoi tham du, tai lieu hop. Route con proxy: /api/meetings/series, /stats, /templates."
  chat     = "chat (~85 phan tram, doi-chieu-base-C-office.md muc chat). CAN THEM (doi chieu Node server/modules/chat): thread/tra loi theo luong, @mention, chuyen tin nhan -> cong viec/de xuat, gui/forward file, reactions, tim kiem tin nhan, ghim."
  tables   = "tables (~85 phan tram, doi-chieu-base-C-office.md muc tables). CAN THEM (doi chieu Node server/modules/tables): view kanban/lich/gallery, cong thuc (formula field), loc + sap xep luu lai, lien ket ban (link field), phan quyen theo view."
}

$prompts = @{}
foreach ($k in $gaps.Keys) {
  $prompts[$k] = "Ban la phien Lane Module '$k' cua CloneBase (tu chay, khong cho duyet tung buoc). Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 8.3' + khao sat tinh nang: " + $gaps[$k] + " " + $safe + " " + $common + " " + $gate
}

$opened = 0
foreach ($l in $lanes) {
  $path = "D:\code banqlda\$($l.path)"
  $branch = "module/$($l.key)-83"
  if (-not (Test-Path $path)) {
    Write-Host "Tao worktree $path (nhanh $branch tu origin/main)..."
    git -C $repo worktree add $path -b $branch origin/main 2>$null
    if (-not (Test-Path $path)) { git -C $repo worktree add $path $branch 2>$null }
  }
  if (-not (Test-Path $path)) { Write-Host "BO QUA $($l.key): khong tao duoc worktree $path"; continue }

  $prompt = $prompts[$l.key]
  $inner = "Set-Location `"$path`"; Write-Host '=== WAVE8.3 lane: $($l.key) (cong thu $($l.port)) ==='; & `"$claude`" --dangerously-skip-permissions `"$prompt`""
  $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($inner))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-EncodedCommand", $enc)
  $opened++
  Start-Sleep -Seconds 60
}

Write-Host ""
Write-Host "Da mo $opened terminal WAVE 8.3. GATE = rust-anything (ra-check.ps1 <m>, chay bang powershell) + kiem-tuyen. Xong lane nao push nhanh module/<m>-83 + bao Nen gop."
Write-Host "RANG BUOC: KHONG giet platform-web (gateway live 8080) - build target rieng. Giu RBAC 2 lop. KHONG secret len Git."
