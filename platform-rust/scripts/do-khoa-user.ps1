# do-khoa-user.ps1 — do HINH DANG khoa `user` cua /api/auth/login va /api/auth/me,
# giua Node va cong Rust, tren CUNG mot CSDL tam.
#
# VI SAO CO TEP NAY: bo kiem hop dong KHONG thay duoc khoa `user` (core/api-test.mjs:31
# chuan hoa `d.user || d`, nen hinh dang nao cung xanh). Ngay 29/12 dung cho do lot mot
# hoi quy: lane xlsx/docx doi khoa `user` sang `publicUser` that (khong co `is_admin`),
# lane training them flatUser() mo khoa do ra lam nguoi dung hien tai => menu quan tri
# tat voi chinh tai khoan quan tri, ma ca 29 bo kiem van 0 loi.
#
# Dung chung bay va cach dung cong nhu gate-mod.ps1: xem phan dau tep do.
#   .\platform-rust\scripts\do-khoa-user.ps1 -NodePort 8491 -RustPort 8492
# Thoat 0 = du truong giao dien can; 1 = thieu (man hinh se hong).
param(
  [int]$NodePort = 8491,
  [int]$RustPort = 8492,
  # Mac dinh = CHINH cay chua tep nay (<repo>/platform-rust/scripts/do-khoa-user.ps1 -> <repo>),
  # khong phai kho chinh. Lane 2 bat duoc 29/12: de cung duong dan kho chinh thi lane chay tu
  # worktree ma quen truyen -Repo se dung ma nguon CUA KHO CHINH, tuc do nham cay — dung cai bay
  # ma gate-mod.ps1 van phai dan bang tay. Suy tu $PSScriptRoot thi khong con bay do.
  [string]$Repo = (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent),
  [int]$BootTimeoutSec = 150
)
$ErrorActionPreference = 'Stop'

$exe = Join-Path $Repo 'platform-rust\target\debug\platform-web.exe'
if (-not (Test-Path $exe)) { Write-Host "[do] THIEU $exe — chay .\build.ps1 build -p platform-web truoc"; exit 1 }
$inUse = @()
foreach ($p in @($NodePort, $RustPort)) {
  try { if (Get-NetTCPConnection -State Listen -LocalPort $p -EA Stop) { $inUse += $p } } catch { }
}
if ($inUse.Count -gt 0) {
  Write-Host "[gate] CONG $($inUse -join ', ') DANG CO NGUOI NGHE — dung lai."
  Write-Host "[gate] Chay tiep se do nham may chu cua lane khac va ra so lieu sai."
  Write-Host "[gate] Chon cap cong khac, hoac tim xem ai dang giu: Get-NetTCPConnection -State Listen -LocalPort $($inUse[0]) | Select-Object OwningProcess"
  exit 1
}

$tmp = Join-Path $env:TEMP ('qtdh-gate-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force $tmp | Out-Null
Write-Host "[do] khoa ``user``  |  kho: $Repo  |  Node $NodePort  Rust $RustPort  |  tam: $tmp"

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
Remove-Item Env:DB_FILE,Env:MAIL_OUT_DIR,Env:HTTPS_KEY,Env:HTTPS_CERT,Env:SECURE_COOKIE,Env:UPLOAD_DIR -EA SilentlyContinue
$node = Start-Process -FilePath 'node' -ArgumentList 'server\index.js' -WorkingDirectory $Repo `
  -RedirectStandardOutput (Join-Path $tmp 'node.log') -RedirectStandardError (Join-Path $tmp 'node.err.log') `
  -PassThru -WindowStyle Hidden
Write-Host "[gate] Node pid $($node.Id)"
if (-not (Wait-Up "http://127.0.0.1:$NodePort/api/meta" $BootTimeoutSec 'Node')) {
  Get-Content (Join-Path $tmp 'node.err.log') -Tail 30 -EA SilentlyContinue
  $node | Stop-Process -Force -EA SilentlyContinue; exit 1
}

# ---- 1b. Bu du nhan vien thu cho personas(). PHAI chay o CA HAI che do va luon
# nham vao NODE, de ban qua cong Rust va ban doi chieu Node co cung du lieu —
# bu mot ben thoi thi so lieu het so sanh duoc. Ly do day du: xem dau tep
# tests/contract/lib/prep-personas.mjs (bo gieo chi co 3 nguoi, bo kiem can 5).
$env:QTDH_ADMIN_PW = $adminPw; $env:QTDH_DEFAULT_PW = $defPw; $env:QTDH_TEST_PW = $testPw
$env:BASE = "http://127.0.0.1:$NodePort"
Push-Location $Repo
try { & node tests/contract/lib/prep-personas.mjs } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) {
  Write-Host "[gate] buoc chuan bi nguoi thu HONG — dung lai, vi chay tiep se ra so lieu sai"
  $node | Stop-Process -Force -EA SilentlyContinue; exit 1
}
Remove-Item Env:BASE -EA SilentlyContinue

$rust = $null
$target = "http://127.0.0.1:$NodePort"
if ($true) {
  # ---- 2. Cong Rust, proxy phan chua port ve Node. Bat HET co de do dung ban Rust.
  $env:DATABASE_URL = "sqlite:$($tmp -replace '\\','/')/app.db"
  # BAY THU SAU (lane 6 bat duoc 28/12): Rust doc UPLOAD_DIR, mac dinh '../data/uploads'
  # tinh tu thu muc lam viec 'platform-rust' => THU MUC data/ CUA KHO. Node thi doc theo
  # DATA_DIR=$tmp. Khong dat bien nay thi Rust ghi tep tai len vao data/uploads cua kho
  # con Node doc o $tmp\uploads, nen MOI tuyen con proxy ve Node ma phai doc tep da tai
  # len deu hong oan. Lane 6 do duoc: sau mot luot docs-esign, $tmp\uploads co 0 tep con
  # data/uploads cua worktree co 15 tep moi; trieu chung la POST /api/esign/{id}/number
  # tra 409 "Tep cua ho so ky da bi mat tren may chu" — thong bao cua NODE
  # (server/modules/esign/service.js:236), khong phai loi ban port.
  # Nang hon: chay tu kho chinh thi day la data/ THAT. Cac luot do ngay 28/12 truoc ban va
  # nay da ghi 121 tep thu vao D:\code banqlda\CloneBase\data\uploads (CSDL khong bi
  # cham). Vi vay moi so lieu BEN RUST do truoc ban va nay deu phai do lai; ben Node khong doi.
  $env:UPLOAD_DIR = (Join-Path $tmp 'uploads')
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


# ---- 3. Do hinh dang khoa `user`
$env:DB_PATH = (Join-Path $tmp 'app.db')
Write-Host "[do] ==== do-khoa-user.mjs  Node $NodePort  vs  Rust $RustPort ===="
Push-Location $Repo
try {
  & node platform-rust/scripts/do-khoa-user.mjs "http://127.0.0.1:$NodePort" "http://127.0.0.1:$RustPort" 'admin' $testPw $adminPw $defPw
  $code = $LASTEXITCODE
} finally { Pop-Location }

Write-Host "[do] don may chu"
$node,$rust | Where-Object { $_ } | Stop-Process -Force -EA SilentlyContinue
Write-Host "[do] nhat ky + DB giu lai de xem: $tmp"
exit $code
