<#
  gate-mod.ps1 — chay tests/contract/<bo> qua CONG RUST (hoac qua Node de doi chieu),
  trong mot moi truong rieng: Node + Rust rieng, DB tam, cong rieng.

  KHONG BAO GIO dung cong 8080/8081 va KHONG dung data/app.db that:
  do la he dang chay voi du lieu nguoi dan.

  VI DU
    .\gate-mod.ps1 -Suites hrm -NodePort 8401 -RustPort 8402
    .\gate-mod.ps1 -Suites hrm -NodePort 8401 -RustPort 8402 -NodeControl   # ban doi chieu
    .\gate-mod.ps1 -Suites kpi,goals,dashboard -NodePort 8413 -RustPort 8414

  CHAY MOI LAN MOT BO, DUNG DON NHIEU BO VAO MOT LUOT
    Cac bo kiem KHONG doc lap voi nhau: bo chay truoc sua vai tro nguoi dung va lam
    hong phep chon nguoi thu cua bo chay sau tren cung mot CSDL. Da do duoc 28/12:
    chay 28 bo lien mot mach thi `hrm` chet voi "Thieu nguoi thu vai tro staff5",
    nhung chay rieng tren CSDL sach thi `hrm` dat 275/0 tren Node. Moi lan goi script
    nay tao mot CSDL tam moi, nen cu goi rieng tung bo thi so lieu moi dung.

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
  [switch]$MotBo,            # noi bo: da la mot bo don, khong no ra nua
  [switch]$BoQuaCucBo,       # bo qua luot rieng chay cac buoc "local" (mac dinh: CO chay)
  [string]$Repo = 'D:\code banqlda\CloneBase',
  [int]$BootTimeoutSec = 150
)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $Repo 'platform-rust\target\debug\platform-web.exe'
if (-not (Test-Path $exe)) { Write-Host "[gate] THIEU $exe — chay .\build.ps1 build -p platform-web truoc"; exit 1 }

# MOI BO MOT CSDL SACH.
# Loc theo TEN PHAN HE co the no ra nhieu bo: 'tables' keo theo 'tables-automation',
# 'drive' keo theo 'news-drive-chat', 'kpi' keo theo 'kpi-goals'. Chay het tren MOT
# may chu nghia la chung MOT CSDL, trong khi cac bo deu duoc viet voi gia dinh CSDL sach
# => ket qua phu thuoc BO NAO CHAY TRUOC (29/12: news-drive-chat 3 loi han muc khi chay
# sau 'drive', nhung 242/0 khi chay rieng; kpi-goals 3 loi sau 'kpi', 145/0 sau 'goals').
# Vi vay: no ra >1 bo thi chay TUNG BO, moi bo mot may chu + CSDL rieng.
if (-not $MotBo) {
  # Tu tach dau phay. Goi tu bash qua `powershell -File`, hoac truyen -Suites "a,b" trong nhay,
  # thi ca cum toi noi nhu MOT chuoi, nen kieu [string[]] khong cuu duoc -- cong se di tim mot
  # phan he ten "a,b" va bao khong co. Da vap hai lan (30/12), vap ca o luot quet toan bo.
  $Suites = @($Suites | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  $dsBo = @(& node (Join-Path $Repo 'tests\contract\run.mjs') --chi-ten @Suites)
  if ($LASTEXITCODE -ne 0) { Write-Host '[gate] Khong liet ke duoc bo kiem'; exit 1 }
  if ($dsBo.Count -gt 1) {
    Write-Host "[gate] '$($Suites -join ', ')' no ra $($dsBo.Count) bo: $($dsBo -join ', ')"
    Write-Host '[gate] Chay TUNG BO tren CSDL sach rieng de ket qua khong phu thuoc thu tu.'
    $np = $NodePort; $rp = $RustPort; $soLoi = 0
    foreach ($b in $dsBo) {
      Write-Host ''
      Write-Host "[gate] ---- bo '$b'  (Node $np, Rust $rp)"
      $tham = @{ Suites = $b; NodePort = $np; RustPort = $rp; Repo = $Repo;
                 BootTimeoutSec = $BootTimeoutSec; MotBo = $true }
      if ($NodeControl) { $tham['NodeControl'] = $true }
      # Phai CHUYEN TIEP co nay: thieu no thi luot trong van chay luot cuc bo, tuc '-BoQuaCucBo'
      # o luot ngoai khong co tac dung gi.
      if ($BoQuaCucBo) { $tham['BoQuaCucBo'] = $true }
      & $PSCommandPath @tham
      if ($LASTEXITCODE -ne 0) { $soLoi++ }
      $np += 2; $rp += 2
    }
    Write-Host ''
    Write-Host "[gate] XONG $($dsBo.Count) bo | $soLoi bo co loi."
    if ($soLoi -gt 0) { exit 1 } else { exit 0 }
  }
}

# BAY THU BAY (lane 3 bat duoc 28/12): DUNG CONG MA Wait-Up KHONG PHAT HIEN RA.
# Mot tien trinh la giu san $NodePort => Node cua gate chet EADDRINUSE, nhung Wait-Up van
# thay /api/meta tra loi — cua MAY CHU LANE KHAC — nen chay tiep va hong o buoc chuan bi voi
# "[prep] Khong dang nhap duoc admin: Ten dang nhap hoac mat khau khong dung". Trieu chung
# trong nhu loi mat khau, that ra la loi cong: rat de chan sai. Vi vay chan ngay tu dau.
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
Write-Host "[gate] bo kiem: $($Suites -join ', ')  |  Node $NodePort  Rust $RustPort  |  tam: $tmp"

function New-TestPw([string]$pre) {
  $d = -join (1..3 | ForEach-Object { [char](Get-Random -Minimum 48 -Maximum 58) })
  $u = -join (1..3 | ForEach-Object { [char](Get-Random -Minimum 65 -Maximum 91) })
  $l = -join (1..8 | ForEach-Object { [char](Get-Random -Minimum 97 -Maximum 123) })
  $pre + $d + $u + $l
}
$adminPw = New-TestPw 'Ad@'; $defPw = New-TestPw 'Df@'; $testPw = New-TestPw 'Kt@'
$eventSecret = New-TestPw 'Ev@'
# Khoa admin tong dung rieng cho luot kiem (bo 'apps'); may chu va bo kiem cung doc bien nay.
$env:PLATFORM_ADMIN_KEY = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')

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
# BAY (do 02/01/2027): cac khoi phep kiem "chi cong Rust" tu do lay cach rieng (co mot truong
# trong JSON, mot tuyen tra 200...) roi `if (co) { ... }`. Neu phep do hong thi khoi bi bo qua AM
# THAM ma cong van bao DAT - 11/21 khoi dang nhu vay. Bien nay noi thang dang chay luot nao, de
# moi khoi khang dinh duoc "o luot Rust thi BAT BUOC phai chay", khong doan tu du lieu tra ve.
$env:CONTRACT_LEG = if ($NodeControl) { 'node' } else { 'rust' }
if (-not $NodeControl) {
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

# ---- 3. Chay bo doi chieu
$env:DB_PATH = (Join-Path $tmp 'app.db')   # cac buoc "db": true can bien nay
# LO (do 02/01/2027): core/files-test.mjs chi kiem co `can_delete` / `locked_for_signing` khi co
# CONTRACT_FILES_FLAGS=1, ma khong noi nao dat bien nay => nhung phep kiem do CHUA BAO GIO chay
# trong cong kiem. Bat o luot Rust (ban Node khong co hai co nay nen luot Node de tat).
if ($NodeControl) { Remove-Item Env:CONTRACT_FILES_FLAGS -ErrorAction SilentlyContinue } else { $env:CONTRACT_FILES_FLAGS = '1' }
Write-Host "[gate] ==== run.mjs $($Suites -join ' ') --base $target ===="
Push-Location $Repo
try {
  # $MotBo: da tach ra chay tung bo => chon DUNG thu muc bo, khong de ten phan he
  # keo theo bo khac (vd 'kpi' keo theo 'kpi-goals' vi bo do khai modules: ['kpi']).
  if ($MotBo) { $doiSo = @(); foreach ($b in $Suites) { $doiSo += '--bo'; $doiSo += $b } }
  else        { $doiSo = $Suites }
  & node tests/contract/run.mjs --base $target @doiSo
  # BAT MA THOAT NGAY. Cac lenh ben duoi (liet ke bo co buoc 'local', luot cuc bo) deu ghi de
  # $LASTEXITCODE, nen doc no o cuoi se LAY NHAM ma cua lenh liet ke (luon 0) va BAO DAT du bo
  # kiem vua BAO LOI. Do 31/12: bo 'admin' loi 1 phep ma dong tong ket in '0 bo co loi'.
  $maChinh = $LASTEXITCODE
  # LUOT RIENG cho cac buoc "local": run.mjs bo qua chung khi co --base (run.mjs:190), nen
  # tu truoc toi nay chung CHUA TUNG chay trong cong kiem -- 231 phep that (do 31/12), trong do
  # payroll chiem 154. Bo --base thi runner tu dung may chu nen chung moi chay.
  # Dung CUNG $tmp nen van khong dung data/app.db that.
  # Xem docs/song-song/PHEP-THU-KHONG-BAO-GIO-CHAY.md
  if (-not $BoQuaCucBo) {
    # Dung CUNG kieu ghim nhu $doiSo: ten phan he NO RA keo theo bo khac (vd 'admin' keo 'core'),
    # nen neu truyen @Suites tho thi luot cuc bo chay LAP (do 31/12: core chay 3 lan, hrm 2 lan).
    $thamCucBo = @(); foreach ($b in $Suites) { $thamCucBo += '--bo'; $thamCucBo += $b }
    $coCucBo = @(& node (Join-Path $Repo 'tests\contract\run.mjs') --chi-ten-cuc-bo @thamCucBo)
    foreach ($b in $coCucBo) {
      if (-not $b) { continue }
      Write-Host "[gate] ---- luot cuc bo (buoc 'local') cho bo '$b'"
      # LUOT NAY CHAY TREN NODE, khong phai cong Rust: khong co --base nen runner tu dung mot may
      # chu NODE moi, va chay CA cac buoc khong-local cua bo do tren Node. Vi vay phai noi dung su
      # that cho bo kiem, neu khong cac khoi "chi cong Rust" se doi Node co tinh nang cua Rust.
      # (Do 02/01/2027: chinh vi thieu hai dong nay ma 5 phep canh moi them bao LOI oan.)
      $legCu = $env:CONTRACT_LEG; $coTepCu = $env:CONTRACT_FILES_FLAGS
      $env:CONTRACT_LEG = 'node'; Remove-Item Env:CONTRACT_FILES_FLAGS -ErrorAction SilentlyContinue
      & node tests/contract/run.mjs --bo $b
      $env:CONTRACT_LEG = $legCu; if ($coTepCu) { $env:CONTRACT_FILES_FLAGS = $coTepCu }
      if ($LASTEXITCODE -ne 0) { $maChinh = $LASTEXITCODE }
    }
  }
  # Giu ma thoat ngay: thieu dong 'exit $maBoKiem' o cuoi thi 'powershell -File gate-mod.ps1'
  # tra 0 du bo kiem bao LOI.
  $maBoKiem = $maChinh
}
finally {
  Pop-Location
  if ($rust) { Write-Host "[gate] dung Rust pid $($rust.Id)" }
  Write-Host "[gate] dung Node pid $($node.Id)"
  @($node,$rust) | Where-Object { $_ } | Stop-Process -Force -EA SilentlyContinue
  # Loi 5xx may chu ghi lai: bo kiem co the van DAT trong khi may chu da 500. Chi BAO, khong lam do
  # (con nhieu cho chua va — xem docs/song-song/LOI-500-AM-THAM.md).
  $l500 = @()
  # -EA SilentlyContinue chi GIAU thong bao loi; cmdlet van hong nen MA THOAT van sai.
  # O che do -NodeControl thi Rust khong chay, rust.log khong ton tai, va ca kich ban thoat ma 1
  # DU moi bo kiem deu DAT. Hai tuyen doc lap bao cung loi nay (31/12). Nen kiem tep CO truoc.
  $tepRust = Join-Path $tmp 'rust.log'
  $tepNode = Join-Path $tmp 'node.err.log'
  if (Test-Path $tepRust) {
  $l500 += Select-String -Path $tepRust -Pattern 'http 5xx: (\d+ \S+ \S+)' -EA SilentlyContinue |
    ForEach-Object { 'Rust ' + $_.Matches[0].Groups[1].Value }
  }
  if (Test-Path $tepNode) {
  $l500 += Select-String -Path $tepNode -Pattern '^\[error\] (\S+ [^\s?]+?)(\?\S*)?:' -EA SilentlyContinue |
    ForEach-Object { 'Node ' + $_.Matches[0].Groups[1].Value }
  }
  if ($l500.Count -gt 0) {
    Write-Host "[gate] MAY CHU GHI $($l500.Count) LOI 5xx:"
    $l500 | Group-Object | Sort-Object Name | ForEach-Object { Write-Host "[gate]   $($_.Count) x $($_.Name)" }
  }
  Write-Host "[gate] nhat ky + DB giu lai de xem: $tmp"
}
exit $maBoKiem
