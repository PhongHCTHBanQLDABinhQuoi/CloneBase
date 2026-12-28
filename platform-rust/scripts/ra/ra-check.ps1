# ra-check.ps1 <module> - GATE doi chieu Node<->Rust bang rust-anything cho 1 module.
#   record hanh vi Node -> replay gateway Rust (ban sao DB seed) -> diff status/header/body.
# Chay TRONG worktree cua module (rust/app-cases co lap theo checkout). Yeu cau:
#   - platform-rust/scripts/ra/inputs/<module>.jsonl : request can kiem (Cookie dung qtdh_sid=__TOKEN__)
#   - (tuy) $env:RA_EXE = duong dan target-<m>\debug\platform-web.exe de test BINARY ban vua build
# Dung: $env:RA_EXE="D:\...\target-booking\debug\platform-web.exe"
#        powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 booking
# (PowerShell - KHONG dung bash: Git-bash mangle path doi so -> rust-anything dat thu muc server sai, os error 183.)
param([Parameter(Mandatory=$true)][string]$Module)
$ErrorActionPreference = 'Stop'
$ROOT = (git rev-parse --show-toplevel).Trim()
Set-Location $ROOT
$RA    = Join-Path $ROOT 'platform-rust\scripts\ra'
$RAEXE = 'C:\Users\ADMIN\.cargo\bin\rust-anything.exe'
$enc   = New-Object System.Text.UTF8Encoding $false   # no-BOM

Write-Host "[ra-check] seed (neu thieu)..."
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RA 'seed-db.ps1')
$token = (Get-Content (Join-Path $RA 'seed\token.txt') -Raw).Trim()

$src = Join-Path $RA ("inputs\$Module.jsonl")
if (-not (Test-Path $src)) { Write-Host "[ra-check] THIEU $src - hay viet request cua module (Cookie qtdh_sid=__TOKEN__)"; exit 2 }
$inputs = Join-Path $RA "$Module-inputs.jsonl"
$lines  = ([System.IO.File]::ReadAllLines($src, $enc)) -replace '__TOKEN__', $token   # doc UTF-8 (tranh mojibake ANSI PS5.1)
[System.IO.File]::WriteAllText($inputs, ($lines -join "`n") + "`n", $enc)

Remove-Item -Recurse -Force (Join-Path $ROOT 'rust\app-cases') -ErrorAction SilentlyContinue
Write-Host "[ra-check] record (Node)... inputs=$inputs"
& $RAEXE app record . --http --name qtdh --inputs $inputs --no-traps --ready-timeout 150 `
  --normalize timestamps --normalize json --timeout 90 `
  -- powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RA 'orig-node.ps1')

# ETag (Express) + Set-Cookie (gia han phien) la ha tang HTTP, khong phai logic module -> bo khoi so sanh.
Get-ChildItem (Join-Path $ROOT 'rust\app-cases\http\*.toml') | ForEach-Object {
  $c = [System.IO.File]::ReadAllText($_.FullName, $enc)   # doc UTF-8 (TOML do rust-anything ghi UTF-8)
  $c = $c -replace '(?m)^etag = .*\r?\n', ''
  $c = $c -replace '(?m)^set-cookie = .*\r?\n', ''
  # X-Total-Count/X-Truncated: header cong Rust them co chu dich (bao danh sach bi cat), Node khong co.
  $c = $c -replace '(?m)^optional_headers = \[\]', 'optional_headers = ["x-total-count", "x-truncated"]'
  $c = $c -replace '"header set-cookie",?\s*', ''
  $c = $c -replace ',(\s*\])', '$1'
  $c = $c -replace '(?m)^\s*literal = \[\s*\]\r?\n', ''
  [System.IO.File]::WriteAllText($_.FullName, $c, $enc)
}

$exeMsg = if ($env:RA_EXE) { " = $env:RA_EXE" } else { "" }
Write-Host "[ra-check] replay (Rust$exeMsg)..."
& $RAEXE app replay . --build 'powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust/scripts/ra/build-rust.ps1' --timeout 90
Write-Host "[ra-check] report: rust\app-cases\replay-report.md"
