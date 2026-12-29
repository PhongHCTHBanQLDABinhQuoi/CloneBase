# chay-thu.ps1 — dung mot BAN CHAY THU cho nguoi dung bam tay, du lieu gieo san, KHONG dung
# `data/app.db` that va KHONG dung cong 8080/8081 (do la he thong dang chay that).
#
# Node lam may chu nen (cac tuyen chua port), cong Rust dung truoc va phuc vu giao dien Vue.
# Mo trinh duyet vao dia chi cong Rust la thay toan bo he thong.
#
# Dung chung cach dung may chu voi gate-mod.ps1 — ke ca cac bay da ghi o dau tep do
# (UPLOAD_DIR theo DATA_DIR, kiem cong trung truoc khi dung).
#
#   .\platform-rust\scripts\chay-thu.ps1
#   .\platform-rust\scripts\chay-thu.ps1 -NodePort 8601 -RustPort 8600 -MatKhau 'Chon@MatKhau123'
#
# Dung lai: Stop-Process -Id <pid in ra>  (hoac dong cua so PowerShell neu chay truc tiep)
param(
  [int]$NodePort = 8601,
  [int]$RustPort = 8600,
  [string]$Repo = (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent),
  [string]$ThuMucDuLieu = '',          # mac dinh: tao moi trong %TEMP%; dua duong dan cu de giu du lieu da nhap
  [string]$MatKhau = 'ChayThu@2026',   # mat khau cua tai khoan quan tri TRONG BAN CHAY THU nay
  [int]$BootTimeoutSec = 150
)
$ErrorActionPreference = 'Stop'

if ($NodePort -in 8080,8081 -or $RustPort -in 8080,8081) {
  Write-Host "[thu] TU CHOI: 8080/8081 la he thong dang chay that (dung data/app.db that)."; exit 1
}
$exe = Join-Path $Repo 'platform-rust\target\debug\platform-web.exe'
if (-not (Test-Path $exe)) { Write-Host "[thu] THIEU $exe - chay .\build.ps1 build -p platform-web truoc"; exit 1 }

$inUse = @()
foreach ($p in @($NodePort, $RustPort)) {
  try { if (Get-NetTCPConnection -State Listen -LocalPort $p -EA Stop) { $inUse += $p } } catch { }
}
if ($inUse.Count -gt 0) { Write-Host "[thu] CONG $($inUse -join ', ') dang co nguoi nghe - chon cong khac."; exit 1 }

if ($ThuMucDuLieu) { $tmp = $ThuMucDuLieu; New-Item -ItemType Directory -Force $tmp | Out-Null }
else { $tmp = Join-Path $env:TEMP ('qtdh-chaythu-' + [guid]::NewGuid().ToString('N').Substring(0,8)); New-Item -ItemType Directory -Force $tmp | Out-Null }
Write-Host "[thu] du lieu ban chay thu: $tmp   (KHONG phai data/app.db that)"

function Wait-Up([string]$url, [int]$sec, [string]$what) {
  for ($i=0; $i -lt ($sec*2); $i++) {
    try { Invoke-WebRequest -Uri $url -TimeoutSec 3 -UseBasicParsing | Out-Null; Write-Host "[thu] $what san sang"; return $true }
    catch { if ($_.Exception.Response) { Write-Host "[thu] $what san sang"; return $true } }
    Start-Sleep -Milliseconds 500
  }
  Write-Host "[thu] $what KHONG len duoc sau $sec giay"; return $false
}

# --- Node: may chu nen
$env:PORT = "$NodePort"; $env:HOST = '127.0.0.1'; $env:DATA_DIR = $tmp
$env:DISABLE_JOBS = 'true'; $env:MAIL_TRANSPORT = 'file'
$env:SEED_DEMO = 'true'; $env:ADMIN_PASSWORD = $MatKhau; $env:DEFAULT_PASSWORD = $MatKhau
Remove-Item Env:DB_FILE,Env:MAIL_OUT_DIR,Env:HTTPS_KEY,Env:HTTPS_CERT,Env:SECURE_COOKIE,Env:UPLOAD_DIR -EA SilentlyContinue
$node = Start-Process -FilePath 'node' -ArgumentList 'server\index.js' -WorkingDirectory $Repo `
  -RedirectStandardOutput (Join-Path $tmp 'node.log') -RedirectStandardError (Join-Path $tmp 'node.err.log') `
  -PassThru -WindowStyle Hidden
Write-Host "[thu] Node pid $($node.Id)"
if (-not (Wait-Up "http://127.0.0.1:$NodePort/api/meta" $BootTimeoutSec 'May chu nen')) {
  Get-Content (Join-Path $tmp 'node.err.log') -Tail 30 -EA SilentlyContinue
  $node | Stop-Process -Force -EA SilentlyContinue; exit 1
}

# --- Rust: cong dung truoc, phuc vu giao dien
$env:DATABASE_URL = "sqlite:$($tmp -replace '\\','/')/app.db"
$env:UPLOAD_DIR = (Join-Path $tmp 'uploads')
$env:BIND_ADDR = "127.0.0.1:$RustPort"
$env:NODE_UPSTREAM = "http://127.0.0.1:$NodePort"
$env:PORTED_MODULES = 'news,tasks,requests,hrm,docs,drive,chat,timeoff,attendance,automation,workflow,kpi,dashboard,portal,onboarding,training,esign,recruit,goals,meetings,assets,tables,delegation,booking,admin,citizen,gpmb,ipm,payroll'
$env:PORTED_CORE = 'directory,comments,files,search,home,notifications'
Remove-Item Env:REDIS_URL -EA SilentlyContinue
$rust = Start-Process -FilePath $exe -WorkingDirectory (Join-Path $Repo 'platform-rust') `
  -RedirectStandardOutput (Join-Path $tmp 'rust.log') -RedirectStandardError (Join-Path $tmp 'rust.err.log') `
  -PassThru -WindowStyle Hidden
Write-Host "[thu] Cong Rust pid $($rust.Id)"
if (-not (Wait-Up "http://127.0.0.1:$RustPort/health" 90 'Cong Rust')) {
  Get-Content (Join-Path $tmp 'rust.err.log') -Tail 40 -EA SilentlyContinue
  $node,$rust | Stop-Process -Force -EA SilentlyContinue; exit 1
}

Write-Host ''
Write-Host "  MO TRINH DUYET:  http://127.0.0.1:$RustPort/ui"
Write-Host "  Tai khoan quan tri: admin"
Write-Host "  Du lieu: gieo san trong ban chay thu, KHONG phai du lieu that"
Write-Host "  Dung lai:  Stop-Process -Id $($node.Id),$($rust.Id) -Force"
Write-Host "  Nhat ky:   $tmp\rust.err.log  va  $tmp\node.err.log"
