# locked-build.ps1 <module> - build gateway Rust QUA KHOA semaphore toan may (toi da 2 build/lan).
# Moi worker (subagent/terminal) build qua day -> bao nhieu worker cung chi 2 build that -> khong OOM.
# Vao target rieng target-<module>. ASCII thuan (PS5.1 doc .ps1 theo ANSI).
param([Parameter(Mandatory=$true)][string]$Module)
$ErrorActionPreference = 'Stop'
$ROOT = (git rev-parse --show-toplevel).Trim()
$created = $false
$sem = New-Object System.Threading.Semaphore(2, 2, "Global\clonebase-rust-build", [ref]$created)
Write-Host "[locked-build] $Module : cho slot build (toi da 2 build song song)..."
[void]$sem.WaitOne()
try {
  $env:CARGO_TARGET_DIR = Join-Path $ROOT "target-$Module"
  Set-Location (Join-Path $ROOT 'platform-rust')
  Write-Host "[locked-build] $Module : BUILD (CARGO_TARGET_DIR=$env:CARGO_TARGET_DIR)"
  & .\build.ps1 build -p platform-web
  $exe = Join-Path $ROOT "target-$Module\debug\platform-web.exe"
  if (Test-Path $exe) { Write-Host "[locked-build] $Module : binary = $exe" }
} finally {
  $sem.Release() | Out-Null
  $sem.Dispose()
  Write-Host "[locked-build] $Module : nha slot."
}
