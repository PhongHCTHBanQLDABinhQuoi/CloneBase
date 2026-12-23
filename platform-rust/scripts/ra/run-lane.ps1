# run-lane.ps1 <module> - mo 1 worker claude tu chay hoan thien 1 lane WAVE 8.3 trong tab terminal.
# Prompt ASCII thuan (tranh mangle khi truyen arg non-ASCII cho native exe tren PS5.1).
param([Parameter(Mandatory=$true)][string]$Module)
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"
$wt = "D:\code banqlda\clonebase-$Module"
if (-not (Test-Path $wt)) { Write-Host "KHONG co worktree $wt"; exit 1 }

$gaps = @{
  booking  = "quy tac dat phong (rules), duyet dat, lich + dat lap (recurring), batch, loai tai nguyen, kiem tra trung lich, thong ke. Route con proxy: /api/booking/rules, /bookings/batch."
  esign    = "ky nhieu ben tuan tu/song song, vi tri ky tren tai lieu, nhac ky, tu choi ky, bang chung/nhat ky ky, mau van ban ky. Neu can crate zip/docx cho .docx -> ghi HANG-DOI + bao Nen, dung tu them crate."
  goals    = "OKR check-in dinh ky, scoreboard, viewers/followers, cay muc tieu (alignment cha-con), tien do tu key-result, chu ky. Route proxy: /api/goals/scoreboard, /export, /import."
  requests = "SLA theo gio, uy quyen nguoi duyet (delegation), dieu kien buoc dong, bo dem so phieu, nhan (labels), mau in Word, lien ket lien module, CSV/thong ke."
  docs     = "van thu ND30: so cong van den/di day du, trinh ky + phat hanh, luu tru, so hoa, lien thong, tim kiem cong van. Giu RBAC 2 lop."
  chat     = "thread/tra loi theo luong, @mention, chuyen tin nhan -> cong viec/de xuat, gui/forward file, reactions, tim kiem, ghim."
  tables   = "view kanban/lich/gallery, cong thuc (formula field), loc+sap xep luu lai, link field (lien ket ban), phan quyen theo view."
}
$pct = @{ booking=55; esign=58; goals=60; requests=75; docs=75; chat=85; tables=85 }
$g = $gaps[$Module]; $p = $pct[$Module]

$prompt = @"
Ban la AI hoan thien module '$Module' cua CloneBase (tu chay, khong cho duyet tung buoc) toi khi QUA GATE rust-anything roi commit+push. May Windows, co PowerShell va git-bash.

Worktree cua ban: $wt (nhanh module/$Module-83, DA co code port WIP). File: platform-rust\crates\platform-web\src\$Module.rs (+ $Module\*). Ban Node goc tham chieu: D:\code banqlda\CloneBase\server\modules\$Module (node_modules o repo chinh).

RANG BUOC (bat buoc):
- CHI sua $Module.rs + $Module\* + platform-rust\scripts\ra\inputs\$Module.jsonl. KHONG dung main.rs/.env/config.rs/PORTED_MODULES/Cargo.*.
- Build CHI qua khoa (semaphore toi da 2 build/may): powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\locked-build.ps1 $Module . Cu goi, no tu xep hang. KHONG build cach khac, KHONG Stop-Process platform-web (co gateway live 8080).

BUOC:
1. cd $wt ; git status (xem WIP).
2. Build qua khoa: powershell -File platform-rust\scripts\ra\locked-build.ps1 $Module . build.ps1 bao exit 0 CA KHI LOI -> grep log tim 'error[' / 'error:' / 'could not compile' + kiem target-$Module\debug\platform-web.exe mtime moi. Loi bien dich -> sua $Module.rs roi build lai qua khoa.
3. Inputs GATE: mo platform-rust\scripts\ra\inputs\$Module.jsonl (chua co thi TAO). Moi dong 1 JSON {method,path,headers,body}; request da-xac-thuc dat header \"Cookie\":\"qtdh_sid=__TOKEN__\" (harness tu thay token); POST doi du lieu them \"X-Requested-With\":\"qtdh\". Liet ke cac endpoint CHINH cua module. Mau: platform-rust\scripts\ra\inputs\tasks.jsonl + README.md.
4. GATE (POWERSHELL, KHONG bash): `\$env:RA_EXE=\"$wt\target-$Module\debug\platform-web.exe\"; powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 $Module`. Doc rust\app-cases\replay-report.md: moi diff body/status la 1 lo hong parity -> sua $Module.rs, build lai qua khoa, chay lai ra-check toi khi 'N/N cases passed'.
5. Them: node platform-rust\scripts\kiem-tuyen-gateway.mjs $Module (neu chay duoc).
6. Khi N/N: git add (chi file module + inputs); git commit -m \"feat($Module-83): parity Node + GATE rust-anything N/N\" -m \"Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>\"; git push origin module/$Module-83.
7. Bao lai ngan gon: GATE dat may/may, da lam gi, con vuong gi.

Muc tieu $Module ~$p phan tram -> ~100 phan tram so Node. Thieu chinh: $g Chay lien tuc toi xong. Dung dung worktree khac.
"@

Write-Host "=== WAVE 8.3 lane: $Module (build qua khoa, toi da 2/may) ==="
Set-Location $wt
& $claude --dangerously-skip-permissions $prompt
