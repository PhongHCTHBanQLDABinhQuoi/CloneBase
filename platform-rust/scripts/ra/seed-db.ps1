# Seed DB sạch cho harness rust-anything: Node (SEED_DEMO) -> đổi mật khẩu admin lần đầu -> đóng băng.
# Kết quả: platform-rust/scripts/ra/seed/app.db(+ -wal/-shm). Dùng chung cho mọi module.
$ErrorActionPreference = 'Stop'
$RA   = $PSScriptRoot
$ROOT = (Resolve-Path (Join-Path $RA '..\..\..')).Path
$seedDir = Join-Path $RA 'seed'
$seedDb  = Join-Path $seedDir 'app.db'
$ADMIN_FINAL = 'TrialAdmin2aZ'   # khớp mật khẩu trong *-inputs.jsonl

if (Test-Path $seedDb) { Write-Host "[seed] da co: $seedDb"; return }
Write-Host '[seed] tao DB seed moi...'
New-Item -ItemType Directory -Force -Path $seedDir | Out-Null
$tmp = Join-Path $env:TEMP ('ra-seed-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$log = Join-Path $tmp 'server.log'
$env:PORT='8399'; $env:HOST='127.0.0.1'; $env:DATA_DIR=$tmp; $env:DISABLE_JOBS='true'
$env:MAIL_TRANSPORT='file'; $env:STRICT_MODULES='1'; $env:SEED_DEMO='true'
$env:ADMIN_PASSWORD='TrialAdmin1aZ'; $env:DEFAULT_PASSWORD='TrialDef1aZ'
$srv = Start-Process node -ArgumentList 'server/index.js' -WorkingDirectory $ROOT -PassThru -RedirectStandardOutput $log -RedirectStandardError (Join-Path $tmp 'server.err.log') -WindowStyle Hidden
try {
  $ready=$false
  for ($i=0; $i -lt 150; $i++) {
    try { if ((Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8399/api/meta' -TimeoutSec 3).StatusCode -eq 200) { $ready=$true; break } } catch {}
    Start-Sleep -Milliseconds 500
  }
  if (-not $ready) { throw "Node khong san sang. Log: $log" }
  # PS5.1 nuốt dấu " khi truyền cho curl.exe -> ghi body ra file no-BOM rồi dùng -d @file
  $enc = New-Object System.Text.UTF8Encoding $false
  function Body($name,$json){ $p = Join-Path $tmp $name; [System.IO.File]::WriteAllText($p,$json,$enc); return $p }
  $bLogin1 = Body 'b-login1.json' '{"username":"admin","password":"TrialAdmin1aZ"}'
  $bChange = Body 'b-change.json' ('{"old_password":"TrialAdmin1aZ","new_password":"' + $ADMIN_FINAL + '"}')
  $bLogin2 = Body 'b-login2.json' ('{"username":"admin","password":"' + $ADMIN_FINAL + '"}')
  $cj = Join-Path $tmp 'cookies.txt'
  $r = (curl.exe -s -c $cj -H 'X-Requested-With: qtdh' -H 'Content-Type: application/json' --data-binary ('@' + $bLogin1) http://127.0.0.1:8399/api/auth/login | ConvertFrom-Json)
  $u = if ($r.user) { $r.user } else { $r }
  if ($u.must_change_password) {
    $ch = curl.exe -s -w '|%{http_code}' -b $cj -c $cj -H 'X-Requested-With: qtdh' -H 'Content-Type: application/json' --data-binary ('@' + $bChange) http://127.0.0.1:8399/api/auth/change-password
    Write-Host "[seed] change-password: $ch"
  } else { Write-Host '[seed] admin khong phai doi mat khau (must_change=false)?' }
  # Đăng nhập lần cuối: vừa xác minh mật khẩu mới, vừa TẠO PHIÊN admin + bắt token (ghi vào seed DB).
  $resp = curl.exe -s -i -H 'X-Requested-With: qtdh' -H 'Content-Type: application/json' --data-binary ('@' + $bLogin2) http://127.0.0.1:8399/api/auth/login
  $txt = [string]($resp -join "`n")
  $code = if ($txt -match 'HTTP/1\.1 (\d{3})') { $Matches[1] } else { '?' }
  Write-Host "[seed] verify login mat khau moi: HTTP $code"
  if ("$code" -ne '200') { throw "[seed] verify login that bai (HTTP $code) - seed khong dung" }
  $tm = [regex]::Match($txt, 'qtdh_sid=([A-Za-z0-9_-]+)')
  if (-not $tm.Success) { throw '[seed] khong bat duoc token phien admin' }
  [System.IO.File]::WriteAllText((Join-Path $seedDir 'token.txt'), $tm.Groups[1].Value, $enc)
  Write-Host "[seed] token phien admin -> seed/token.txt (len $($tm.Groups[1].Value.Length))"
  Start-Sleep -Milliseconds 400
} finally {
  if ($srv -and -not $srv.HasExited) { Stop-Process -Id $srv.Id -Force; Start-Sleep -Milliseconds 600 }
}
Copy-Item (Join-Path $tmp 'app.db*') $seedDir -Force   # kèm -wal/-shm
Write-Host "[seed] xong -> $seedDb"
