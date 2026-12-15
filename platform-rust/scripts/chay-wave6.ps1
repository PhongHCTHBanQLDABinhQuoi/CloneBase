# chay-wave6.ps1 - Mo 4 terminal backend tu chay WAVE 6 (CloneBase).
# admin (port module cuoi non-PII) + tasks-parity + 2 cua ren WAVE 5 (contract + kiem-tuyen).
# Chi 2 cua build nang (admin, tasks-parity) => KHONG no RAM nhu WAVE 5 chay 8 cua song song.
#
# Chay:  powershell -ExecutionPolicy Bypass -File "D:\code banqlda\CloneBase\platform-rust\scripts\chay-wave6.ps1"

$ErrorActionPreference = "Continue"
$repo   = "D:\code banqlda\CloneBase"
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"

if (-not (Test-Path $claude)) { Write-Host "KHONG tim thay claude.exe tai $claude"; exit 1 }

Write-Host "Fetch origin de tao worktree moi..."
git -C $repo fetch origin 2>$null

# 4 lane. Thu tu: 2 cua build nang (admin, tasksparity) truoc, gian cach lon de khoi dung nhau khi cargo build;
# 2 cua ren (harden) chay node test qua cong, it RAM.
$lanes = @(
  @{ key = "admin";       branch = "module/admin";        path = "clonebase-admin";       heavy = $true  },
  @{ key = "tasksparity"; branch = "module/tasks-parity";  path = "clonebase-tasksparity"; heavy = $true  },
  @{ key = "hardenA";     branch = "module/harden-a";      path = "clonebase-hardenA";     heavy = $false },
  @{ key = "hardenB";     branch = "module/harden-b";      path = "clonebase-hardenB";     heavy = $false }
)

$prompts = @{
  admin = "Ban la phien Lane B backend module admin cua CloneBase (module non-PII cuoi cung). Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 6 (15/12)' hang admin. Viec: port server/modules/admin (user/phong ban/vai tro/quyen + cau hinh nen) sang Rust theo khuon mau 5 buoc trong BAT-DAU-CHO-AI.md: migration (danh so 0029 neu that su them bang) -> service kiem quyen 2 lop -> dang ky thuc the per-object -> seed_perms -> routes MERGE (khong nest). admin KHONG duoc vuot quyen thuc the da dang ky. GATE: tests/contract/admin 100 phan tram qua cong + kiem-tuyen-gateway.mjs admin sach. Dat GATE thi ghi 'GATE admin dat' vao HANG-DOI va bao Nen; KHONG tu sua main.rs/.env/PORTED_MODULES. Rebase origin/main truoc. Tuan thu CLAUDE.md: kiem quyen 2 lop, khong PII/secret len Git. Chay lien tuc toi het usage limit; vuong thi ghi [~ treo]."
  tasksparity = "Ban la phien Lane B backend tasks-parity cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 6 (15/12)' hang tasks-parity. Viec: sua /api/tasks va /api/tasks/projects trong crates/platform-web/src/tasks de tra MANG dung nhu Node server/modules/tasks (hien dang tra object), roi cap nhat web/ (Vue) doc theo mang. Chay tests/contract/tasks qua cong cho 100 phan tram. KHONG sua main.rs/.env/PORTED_MODULES. Rebase origin/main truoc. Dat thi ghi 'GATE tasks-parity dat' + bao Nen. Tuan thu CLAUDE.md. Chay lien tuc toi het usage limit."
  hardenA = "Ban la phien Lane B ren WAVE 5 (harden-A) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 6 (15/12)' hang harden-A. Viec: khoi dong gateway (build.ps1 run hoac dung binary target/debug co san) roi chay DAY DU tests/contract/meetings, tests/contract/assets, tests/contract/booking QUA CONG + node platform-rust/scripts/kiem-tuyen-gateway.mjs cho 3 module do. Loi nao thi sua file module tuong ung (crates/platform-web/src/{meetings,assets,booking}*) cho dat 100 phan tram. KHONG sua main.rs/.env/PORTED_MODULES. Ghi ket qua + 'GATE <m> dat' vao HANG-DOI, bao Nen. Rebase origin/main truoc. Tuan thu CLAUDE.md. Chay lien tuc toi het usage limit."
  hardenB = "Ban la phien Lane B ren WAVE 5 (harden-B) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 6 (15/12)' hang harden-B. Viec: khoi dong gateway roi chay DAY DU tests/contract/tables, tests/contract/delegation, tests/contract/goals, tests/contract/requests QUA CONG + node platform-rust/scripts/kiem-tuyen-gateway.mjs cho 4 module do. Loi nao sua file module tuong ung cho dat 100 phan tram. KHONG sua main.rs/.env/PORTED_MODULES. Ghi ket qua + 'GATE <m> dat' vao HANG-DOI, bao Nen. Rebase origin/main truoc. Tuan thu CLAUDE.md. Chay lien tuc toi het usage limit."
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
  $inner = "Set-Location `"$path`"; Write-Host '=== WAVE6 lane: $($l.key) ==='; & `"$claude`" --dangerously-skip-permissions `"$prompt`""
  $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($inner))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-EncodedCommand", $enc)
  $opened++
  # Cua build nang gian cach 25s de khong 2 cargo build cung luc; cua ren gian cach 3s.
  if ($l.heavy) { Start-Sleep -Seconds 25 } else { Start-Sleep -Seconds 3 }
}

Write-Host ""
Write-Host "Da mo $opened terminal WAVE 6. Xong lane nao, phien do push nhanh + bao Nen gop/bat."
Write-Host "4 module PII (citizen,gpmb,ipm,payroll) CHUA giao - cho HCTH chuan."
