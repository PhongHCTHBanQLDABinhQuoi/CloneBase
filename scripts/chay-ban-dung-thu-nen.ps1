# Chay BAN DUNG THU o che do nen (khong mo cua so), tu khoi dong lai khi may chu dung.
# - Du lieu rieng: thu muc data-demo; chi mo tren chinh may nay (127.0.0.1:8080).
# - Nhat ky giam sat: data-demo\logs\giam-sat.log (gio khoi dong, gio dung, ma thoat).
# - Dung han: chay scripts\dung-ban-dung-thu.ps1
# Chi dung cho ban dung thu. Ban chinh thuc chay nhu dich vu Windows (xem docs\04 muc 4).

param([string]$DataDir = '')
$ErrorActionPreference = 'Continue'
$root   = Split-Path -Parent $PSScriptRoot
# -DataDir: chay ma nguon o noi khac (ban sao) nhung dung chung du lieu dung thu
$data   = if ($DataDir) { $DataDir } else { Join-Path $root 'data-demo' }
$logDir = Join-Path $data 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$wlog   = Join-Path $logDir 'giam-sat.log'
$outLog = Join-Path $logDir 'demo-out.log'
$errLog = Join-Path $logDir 'demo-err.log'
$port   = 8080

function Write-Log([string]$m) {
  Add-Content -Path $wlog -Value ('[{0:yyyy-MM-dd HH:mm:ss}] {1}' -f (Get-Date), $m)
}

# Chi cho phep mot tien trinh giam sat
$mutex = New-Object System.Threading.Mutex($false, 'Local\QTDH-BanDungThu-8080')
if (-not $mutex.WaitOne(0)) { exit 0 }

Set-Content -Path (Join-Path $logDir 'giam-sat.pid') -Value $PID -Encoding ascii
$env:DATA_DIR = $data
$env:HOST     = '127.0.0.1'
$env:PORT     = "$port"
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Log 'Khong tim thay Node.js, dung giam sat'; exit 1 }

$fails = 0
while ($true) {
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    Write-Log "Cong $port dang co tien trinh khac nghe, cho 30 giay"
    Start-Sleep -Seconds 30
    continue
  }
  Write-Log 'Khoi dong may chu'
  $started = Get-Date
  Add-Content -Path $errLog -Value ('--- {0:yyyy-MM-dd HH:mm:ss} khoi dong ---' -f $started)
  Set-Location -LiteralPath $root
  & cmd.exe /d /c "`"$node`" `"$root\server\index.js`" >> `"$outLog`" 2>> `"$errLog`"" | Out-Null
  $code = $LASTEXITCODE
  $ran = [int]((Get-Date) - $started).TotalSeconds
  # Chay duoi 1 phut ma dung lien tiep thi gian cach dan, tranh vong lap nong
  if ($ran -lt 60) { $fails++ } else { $fails = 0 }
  $wait = [Math]::Min(300, 5 * [Math]::Pow(2, [Math]::Max(0, $fails - 1)))
  Write-Log ("May chu dung sau {0} giay, ma thoat {1}; khoi dong lai sau {2} giay" -f $ran, $code, $wait)
  Start-Sleep -Seconds $wait
}
