# Wrapper build cho bql-platform dưới Rust GNU toolchain (Windows, không admin).
#
# Thêm thư mục "self-contained" của toolchain (chứa dlltool.exe, ld, mingw gcc) vào
# PATH CHỈ trong tiến trình build này — KHÔNG sửa PATH/môi trường vĩnh viễn.
# Tránh lỗi: "error calling dlltool 'dlltool.exe': program not found" khi biên dịch
# windows-sys. Xem docs/00-PHASE1-NEN-TANG.md (ghi chú GNU toolchain).
#
# Dùng y như cargo:  .\build.ps1 build   |   .\build.ps1 test   |   .\build.ps1 run -p platform-web
#
# Lưu ý: KHÔNG dùng ErrorActionPreference='Stop' — cargo in tiến trình ra stderr,
# PowerShell 5.1 sẽ coi đó là lỗi nghiêm trọng và dừng giữa chừng.
$ErrorActionPreference = 'Continue'
# MinGW-w64 portable (winlibs) — có đủ gcc + binutils (as, dlltool, ld) mà bản
# rustup --profile minimal thiếu. Đặt TRƯỚC self-contained để dlltool/as đầy đủ được dùng.
$mingw = Join-Path $env:USERPROFILE 'bql-tools\mingw64\bin'
$sc = Join-Path $env:USERPROFILE '.rustup\toolchains\stable-x86_64-pc-windows-gnu\lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained'
if (Test-Path $sc) { $env:PATH = "$sc;$env:PATH" }
if (Test-Path $mingw) { $env:PATH = "$mingw;$env:PATH" }
$cargo = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe'

# --- Frontend (Vue + Vite) if present: build web/dist for Rust to serve at /ui ---
# Runs when action is 'build' or 'ui'. Safe: skips if no web/ or no npm (does NOT block Rust).
# '.\build.ps1 ui' = build frontend only.  (ASCII-only strings: PS5.1 reads .ps1 as ANSI.)
$web = Join-Path $PSScriptRoot 'web'
$uiOnly = ($args.Count -ge 1 -and $args[0] -eq 'ui')
$doUi = ($args.Count -ge 1 -and ($args[0] -eq 'build' -or $args[0] -eq 'ui'))
if ($doUi -and (Test-Path (Join-Path $web 'package.json'))) {
  if (Get-Command npm -ErrorAction SilentlyContinue) {
    Push-Location $web
    try {
      if (-not (Test-Path (Join-Path $web 'node_modules'))) { & npm ci }
      & npm run build
      if ($LASTEXITCODE -ne 0) { Write-Warning "Frontend build failed (exit $LASTEXITCODE) - Rust still builds; /ui may lack dist." }
    } finally { Pop-Location }
  } else {
    Write-Warning "npm not on PATH - skipping frontend build. Install Node LTS then rerun to get /ui."
  }
  if ($uiOnly) { exit 0 }
}

Push-Location $PSScriptRoot
try { & $cargo @args; exit $LASTEXITCODE } finally { Pop-Location }
