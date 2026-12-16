# Wrapper "bản gốc" cho rust-anything: chạy server Node trên BẢN SAO SẠCH của DB seed.
# rust-anything đặt $env:PORT; Node đọc PORT + HOST trực tiếp.
$ErrorActionPreference = 'Stop'
$ROOT = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path   # CloneBase root
$tmp  = Join-Path $env:TEMP ('ra-node-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'seed\app.db*') $tmp -Force   # kèm -wal/-shm (WAL)
$env:DATA_DIR      = $tmp
$env:HOST          = '127.0.0.1'
$env:DISABLE_JOBS  = 'true'
$env:MAIL_TRANSPORT= 'file'
$env:STRICT_MODULES= '1'
Set-Location $ROOT
node server/index.js
