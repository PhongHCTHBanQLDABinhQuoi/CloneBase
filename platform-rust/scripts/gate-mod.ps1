<#
  gate-mod.ps1 — chay tests/contract/<bo> qua CONG RUST (hoac qua Node de doi chieu),
  trong mot moi truong rieng: Node + Rust rieng, DB tam, cong rieng.

  KHONG BAO GIO dung cong 8080/8081 va KHONG dung data/app.db that:
  do la he dang chay voi du lieu nguoi dan.

  VI DU
    .\gate-mod.ps1 -Suites hrm -NodePort 8401 -RustPort 8402
    .\gate-mod.ps1 -Suites hrm -NodePort 8401 -RustPort 8402 -NodeControl   # ban doi chieu
    .\gate-mod.ps1 -Suites kpi,goals,dashboard -NodePort 8413 -RustPort 8414

  CACH DOC KET QUA
    Chay 2 lan: mot lan qua Rust, mot lan -NodeControl qua Node.
    Chi nhung ca Node DAT ma Rust HONG moi la LECH that cua ban port.
    Ca hong o CA HAI ben la bo kiem sai hoac tinh nang Node cung chua co — khong phai loi cua ban.

  BON CAI BAY DA VA SAN TRONG SCRIPT NAY (toi da dinh het, 28/12)
    1. Mat khau thu: boc ngau nhien tu chu+so thi ~10% ra TOAN CHU, Node tu choi
       "Mat khau phai gom ca chu va so" -> hong ngay buoc chuan bi. Da ep du chu thuong/hoa/so.
    2. INTERNAL_EVENT_SECRET rong -> server/core/internal-events.js tra false, moi su kien
       A3 Rust->Node bi 403, cac ca "phat su kien" hong oan.
    3. Start-Process -ArgumentList voi duong dan co dau cach se bi cat o dau cach
       ($repo = "D:\code banqlda\..."). Dung -WorkingDirectory + duong dan tuong doi.
    4. PowerShell: $env:X = '' KHONG dat chuoi rong ma XOA bien. Dung Remove-Item Env:X.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string[]]$Suites,
  [Parameter(Mandatory=$true)][int]$NodePort,
  [Parameter(Mandatory=$true)][int]$RustPort,
  [switch]$NodeControl,
  [string]$Repo = 'D:\code banqlda\CloneBase',
  [int]$BootTimeoutSec = 150
)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $Repo 'platform-rust\target\debug\platform-web.exe'
if (-not (Test-Path $exe)) { Write-Host "[gate] THIEU $exe — chay .\build.ps1 build -p platform-web truoc"; exit 1 }

$tmp = Join-Path $env:TEMP ('qtdh-gate-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force $tmp | Out-Null
Write-Host "[gate] bo kiem: $($Suites -join ', ')  |  Node $NodePort  Rust $RustPort  |  tam: $tmp"

function New-TestPw([string]$pre) {
  $d = -join (1..3 | ForEach-Object { [char](Get-Random -Minimum 48 -Maximum 58) })
  $u = -join (1..3 | ForEach-Object { [char](Get-Random -Minimum 65 -Maximum 91) })
  $l = -join (1..8 | ForEach-Object { [char](Get-Random -Minimum 97 -Maximum 123) })
  $pre + $d + $u + $l
}
$adminPw = New-TestPw 'Ad@'; $defPw = New-TestPw 'Df@'; $testPw = New-TestPw 'Kt@'
$eventSecret = New-TestPw 'Ev@'

function Wait-Up([string]$url, [int]$sec, [string]$what) {
  for ($i=0; $i -lt ($sec*2); $i++) {
    try { Invoke-WebRequest -Uri $url -TimeoutSec 3 -UseBasicParsing | Out-Null; Write-Host "[gate] $what san sang"; return $true }
    catch { if ($_.Exception.Response) { Write-Host "[gate] $what san sang (tra ma loi, van la song)"; return $true } }
    Start-Sleep -Milliseconds 500
  }
  Write-Host "[gate] $what KHONG len duoc sau $sec giay"; return $false
}

# ---- 1. Node rieng, DB tam, gieo du lieu mau
$env:PORT = "$NodePort"; $env:HOST = '127.0.0.1'; $env:DATA_DIR = $tmp
$env:DISABLE_JOBS = 'true'; $env:MAIL_TRANSPORT = 'file'; $env:STRICT_MODULES = '1'
$env:SEED_DEMO = 'true'; $env:ADMIN_PASSWORD = $adminPw; $env:DEFAULT_PASSWORD = $defPw
$env:INTERNAL_EVENT_SECRET = $eventSecret
Remove-Item Env:DB_FILE,Env:MAIL_OUT_DIR,Env:HTTPS_KEY,Env:HTTPS_CERT,Env:SECURE_COOKIE -EA SilentlyContinue
$node = Start-Process -FilePath 'node' -ArgumentList 'server\index.js' -WorkingDirectory $Repo `
  -RedirectStandardOutput (Join-Path $tmp 'node.log') -RedirectStandardError (Join-Path $tmp 'node.err.log') `
  -PassThru -WindowStyle Hidden
Write-Host "[gate] Node pid $($node.Id)"
if (-not (Wait-Up "http://127.0.0.1:$NodePort/api/meta" $BootTimeoutSec 'Node')) {
  Get-Content (Join-Path $tmp 'node.err.log') -Tail 30 -EA SilentlyContinue
  $node | Stop-Process -Force -EA SilentlyContinue; exit 1
}

$rust = $null
$target = "http://127.0.0.1:$NodePort"
if (-not $NodeControl) {
  # ---- 2. Cong Rust, proxy phan chua port ve Node. Bat HET co de do dung ban Rust.
  $env:DATABASE_URL = "sqlite:$($tmp -replace '\\','/')/app.db"
  $env:BIND_ADDR = "127.0.0.1:$RustPort"
  $env:NODE_UPSTREAM = "http://127.0.0.1:$NodePort"
  $env:PORTED_MODULES = 'news,tasks,requests,hrm,docs,drive,chat,timeoff,attendance,automation,workflow,kpi,dashboard,portal,onboarding,training,esign,recruit,goals,meetings,assets,tables,delegation,booking,admin,citizen,gpmb,ipm,payroll'
  # Nhom 'avatars' VAN TAT: w2 chua port GET /api/avatars/{id}, moi xong mot nua.
  $env:PORTED_CORE = 'directory,comments,files,search,home,notifications'
  Remove-Item Env:REDIS_URL -EA SilentlyContinue
  $rust = Start-Process -FilePath $exe -WorkingDirectory (Join-Path $Repo 'platform-rust') `
    -RedirectStandardOutput (Join-Path $tmp 'rust.log') -RedirectStandardError (Join-Path $tmp 'rust.err.log') `
    -PassThru -WindowStyle Hidden
  Write-Host "[gate] Rust pid $($rust.Id)"
  if (-not (Wait-Up "http://127.0.0.1:$RustPort/health" 90 'Cong Rust')) {
    Get-Content (Join-Path $tmp 'rust.err.log') -Tail 40 -EA SilentlyContinue
    $node,$rust | Stop-Process -Force -EA SilentlyContinue; exit 1
  }
  $target = "http://127.0.0.1:$RustPort"
}

# ---- 3. Chay bo doi chieu
$env:QTDH_ADMIN_PW = $adminPw; $env:QTDH_DEFAULT_PW = $defPw; $env:QTDH_TEST_PW = $testPw
$env:DB_PATH = (Join-Path $tmp 'app.db')   # cac buoc "db": true can bien nay
Write-Host "[gate] ==== run.mjs $($Suites -join ' ') --base $target ===="
Push-Location $Repo
try { & node tests/contract/run.mjs --base $target @Suites }
finally {
  Pop-Location
  if ($rust) { Write-Host "[gate] dung Rust pid $($rust.Id)" }
  Write-Host "[gate] dung Node pid $($node.Id)"
  @($node,$rust) | Where-Object { $_ } | Stop-Process -Force -EA SilentlyContinue
  Write-Host "[gate] nhat ky + DB giu lai de xem: $tmp"
}
