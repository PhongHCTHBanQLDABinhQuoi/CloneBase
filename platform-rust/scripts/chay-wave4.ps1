# chay-wave4.ps1 - Mo 8 terminal backend tu chay WAVE 4 (CloneBase).
# Moi terminal: 1 cua so PowerShell, cd vao worktree, chay claude --dangerously-skip-permissions
# voi prompt tu lay viec tu HANG-DOI.md muc WAVE 4. Chay lien tuc toi het usage limit.
#
# Chay:  powershell -ExecutionPolicy Bypass -File "D:\code banqlda\CloneBase\platform-rust\scripts\chay-wave4.ps1"

$ErrorActionPreference = "Continue"
$repo   = "D:\code banqlda\CloneBase"
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"

if (-not (Test-Path $claude)) { Write-Host "KHONG tim thay claude.exe tai $claude"; exit 1 }

Write-Host "Fetch origin de tao worktree moi khi can..."
git -C $repo fetch origin 2>$null

# Danh sach lane: m = ten module; path = worktree; create/branch = tao worktree neu thieu (recruit)
$lanes = @(
  @{ m = "automation"; path = "D:\code banqlda\clonebase-automation" },
  @{ m = "workflow";   path = "D:\code banqlda\clonebase-workflow" },
  @{ m = "kpi";        path = "D:\code banqlda\clonebase-kpi" },
  @{ m = "dashboard";  path = "D:\code banqlda\clonebase-dashboard" },
  @{ m = "portal";     path = "D:\code banqlda\clonebase-portal" },
  @{ m = "onboarding"; path = "D:\code banqlda\clonebase-onboarding" },
  @{ m = "training";   path = "D:\code banqlda\clonebase-training" },
  @{ m = "recruit";    path = "D:\code banqlda\clonebase-recruit"; branch = "module/recruit"; create = $true }
)

$opened = 0
foreach ($l in $lanes) {
  if ($l.create -and -not (Test-Path $l.path)) {
    Write-Host "Tao worktree $($l.path) (nhanh $($l.branch))..."
    git -C $repo worktree add $l.path -b $l.branch origin/main 2>$null
    if (-not (Test-Path $l.path)) { git -C $repo worktree add $l.path $l.branch 2>$null }
  }
  if (-not (Test-Path $l.path)) { Write-Host "BO QUA $($l.m): khong co worktree $($l.path)"; continue }

  $prompt = "Ban la phien Lane B backend module $($l.m) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 4 (14/12)' lay dung viec module $($l.m) cua ban (full parity vs Node + tests/contract + events.emit; rieng recruit thi port 5 buoc 0028_recruit.sql + recruit.rs; rieng workflow sua GET /api/workflow/jobs tra 401 thay vi 500). Lam theo GIAO THUC XONG VIEC, rebase origin/main truoc, chi sua file module cua minh, KHONG dung main.rs/.env/PORTED_MODULES/workspace.html. Chay lien tuc toi het usage limit; vuong thi ghi [~ treo] roi sang muc ke. Tuan thu CLAUDE.md: kiem quyen 2 lop, khong PII/secret len Git."

  $inner = "Set-Location `"$($l.path)`"; Write-Host '=== WAVE4 lane: $($l.m) ==='; & `"$claude`" --dangerously-skip-permissions `"$prompt`""
  # Bao qua -EncodedCommand (base64 UTF-16LE) de tranh loi nhay khi prompt co dau ( ) ; '
  $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($inner))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-EncodedCommand", $enc)
  $opened++
  Start-Sleep -Milliseconds 800
}

Write-Host ""
Write-Host "Da mo $opened terminal WAVE 4. Moi cua so tu chay. Xong tung module se push nhanh + nhan Nen gop."
