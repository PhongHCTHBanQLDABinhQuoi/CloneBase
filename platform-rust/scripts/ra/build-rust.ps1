# Wrapper "bản dựng" cho rust-anything: chạy gateway Rust trên BẢN SAO SẠCH của DB seed.
# rust-anything đặt $env:PORT; Rust đọc BIND_ADDR + DATABASE_URL (không đọc PORT) -> dịch sang.
# NODE_UPSTREAM='' để chỉ tuyến native trả lời (tuyến chưa port -> 502, không proxy ra Node).
$ErrorActionPreference = 'Stop'
$env:PATH = 'C:\Users\ADMIN\bql-tools\mingw64\bin;' + $env:PATH   # libgcc/libwinpthread cho exe GNU
$tmp  = Join-Path $env:TEMP ('ra-rust-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'seed\app.db*') $tmp -Force   # kèm -wal/-shm (WAL)
$db = Join-Path $tmp 'app.db'
$env:DATABASE_URL = 'sqlite:' + ($db -replace '\\','/')
$env:BIND_ADDR    = '127.0.0.1:' + $env:PORT
$env:NODE_UPSTREAM= ''
# Khớp môi trường của bản Node tham chiếu (orig-node.ps1 / seed-db.ps1).
$env:DEFAULT_PASSWORD = 'TrialDef1aZ'
$env:MAIL_TRANSPORT = 'file'
# Mount route native cho phân hệ đã port (nếu không set, mọi /api/* rơi proxy -> 502)
$env:PORTED_MODULES = 'news,tasks,requests,hrm,docs,drive,chat,timeoff,attendance,automation,workflow,kpi,dashboard,portal,onboarding,training,esign,recruit,goals,meetings,assets,tables,delegation,booking,admin,citizen,gpmb,ipm,payroll'
# Nhóm tuyến lõi (đợt 3): bật hết khi đối chiếu; tên chưa có mã thì không có tác dụng. Đặt sẵn biến để bật riêng.
if (-not $env:PORTED_CORE) { $env:PORTED_CORE = 'directory,avatars,comments,files,me,search,home,notifications' }
# RA_EXE: worker trỏ vào binary target riêng (target-<m>\debug\platform-web.exe); mặc định target chung.
$exe = if ($env:RA_EXE) { $env:RA_EXE } else { (Resolve-Path (Join-Path $PSScriptRoot '..\..\target\debug\platform-web.exe')).Path }
& $exe
