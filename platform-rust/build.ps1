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
Push-Location $PSScriptRoot
try { & $cargo @args; exit $LASTEXITCODE } finally { Pop-Location }
