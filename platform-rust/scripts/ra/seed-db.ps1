# Seed DB sạch cho harness rust-anything: Node (SEED_DEMO) -> đổi mật khẩu admin -> bắt token -> đóng băng.
# Node CHẠY TỪ REPO CHÍNH (có node_modules); seed ghi vào scripts/ra/seed/ của CHECKOUT hiện tại (worktree).
# Kết quả: seed/app.db(+ -wal/-shm) + seed/token.txt. Cổng seed ngẫu nhiên (an toàn khi nhiều worker song song).
$ErrorActionPreference = 'Stop'
$RA   = $PSScriptRoot
$MAIN = 'D:\code banqlda\CloneBase'   # repo chính có node_modules; bản Node là tham chiếu chung
$seedDir = Join-Path $RA 'seed'
$seedDb  = Join-Path $seedDir 'app.db'
$ADMIN_FINAL = 'TrialAdmin2aZ'   # khớp mật khẩu trong inputs

if (Test-Path $seedDb) { Write-Host "[seed] da co: $seedDb"; return }
function FreePort { for ($p=8310; $p -le 8399; $p++){ try { $l=[System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback,$p); $l.Start(); $l.Stop(); return $p } catch {} }; throw '[seed] het cong trong' }
$port = FreePort
$base = "http://127.0.0.1:$port"
Write-Host "[seed] tao DB seed moi (cong $port)..."
New-Item -ItemType Directory -Force -Path $seedDir | Out-Null
$tmp = Join-Path $env:TEMP ('ra-seed-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:PORT="$port"; $env:HOST='127.0.0.1'; $env:DATA_DIR=$tmp; $env:DISABLE_JOBS='true'
$env:MAIL_TRANSPORT='file'; $env:STRICT_MODULES='1'; $env:SEED_DEMO='true'
$env:ADMIN_PASSWORD='TrialAdmin1aZ'; $env:DEFAULT_PASSWORD='TrialDef1aZ'
$srv = Start-Process node -ArgumentList 'server/index.js' -WorkingDirectory $MAIN -PassThru -RedirectStandardOutput (Join-Path $tmp 's.log') -RedirectStandardError (Join-Path $tmp 's.err') -WindowStyle Hidden
try {
  $ready=$false
  for ($i=0;$i -lt 180;$i++){ try { if ((Invoke-WebRequest -UseBasicParsing "$base/api/meta" -TimeoutSec 3).StatusCode -eq 200){$ready=$true;break} } catch {}; Start-Sleep -Milliseconds 500 }
  if (-not $ready){ throw "[seed] Node khong san sang. Log: $(Join-Path $tmp 's.log')" }
  $enc = New-Object System.Text.UTF8Encoding $false
  function Body($name,$json){ $p = Join-Path $tmp $name; [System.IO.File]::WriteAllText($p,$json,$enc); return $p }
  $bLogin1 = Body 'b1.json' '{"username":"admin","password":"TrialAdmin1aZ"}'
  $bChange = Body 'bc.json' ('{"old_password":"TrialAdmin1aZ","new_password":"' + $ADMIN_FINAL + '"}')
  $bLogin2 = Body 'b2.json' ('{"username":"admin","password":"' + $ADMIN_FINAL + '"}')
  $cj = Join-Path $tmp 'cj.txt'
  $r = (curl.exe -s -c $cj -H 'X-Requested-With: qtdh' -H 'Content-Type: application/json' --data-binary ('@'+$bLogin1) "$base/api/auth/login" | ConvertFrom-Json)
  $u = if ($r.user) { $r.user } else { $r }
  if ($u.must_change_password) {
    $ch = curl.exe -s -w '|%{http_code}' -b $cj -c $cj -H 'X-Requested-With: qtdh' -H 'Content-Type: application/json' --data-binary ('@'+$bChange) "$base/api/auth/change-password"
    Write-Host "[seed] change-password: $ch"
  }
  $resp = curl.exe -s -i -H 'X-Requested-With: qtdh' -H 'Content-Type: application/json' --data-binary ('@'+$bLogin2) "$base/api/auth/login"
  $txt = [string]($resp -join "`n")
  $code = if ($txt -match 'HTTP/1\.1 (\d{3})') { $Matches[1] } else { '?' }
  Write-Host "[seed] verify login mat khau moi: HTTP $code"
  if ("$code" -ne '200') { throw "[seed] verify login that bai (HTTP $code)" }
  $tm = [regex]::Match($txt, 'qtdh_sid=([A-Za-z0-9_-]+)')
  if (-not $tm.Success) { throw '[seed] khong bat duoc token phien admin' }
  [System.IO.File]::WriteAllText((Join-Path $seedDir 'token.txt'), $tm.Groups[1].Value, $enc)
  Write-Host "[seed] token phien admin -> seed/token.txt (len $($tm.Groups[1].Value.Length))"
} finally {
  if ($srv -and -not $srv.HasExited) { Stop-Process -Id $srv.Id -Force; Start-Sleep -Milliseconds 600 }
}
Copy-Item (Join-Path $tmp 'app.db*') $seedDir -Force   # kèm -wal/-shm
Write-Host "[seed] xong -> $seedDb"
