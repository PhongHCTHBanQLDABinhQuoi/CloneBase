# chay-wave5.ps1 - Mo 8 terminal backend tu chay WAVE 5 (CloneBase).
# Moi terminal: 1 cua so PowerShell, cd vao worktree, chay claude --dangerously-skip-permissions
# voi prompt tu lay viec tu HANG-DOI.md muc WAVE 5. Chay lien tuc toi het usage limit.
#
# Chay:  powershell -ExecutionPolicy Bypass -File "D:\code banqlda\CloneBase\platform-rust\scripts\chay-wave5.ps1"

$ErrorActionPreference = "Continue"
$repo   = "D:\code banqlda\CloneBase"
$claude = "C:\Users\ADMIN\.local\bin\claude.exe"

if (-not (Test-Path $claude)) { Write-Host "KHONG tim thay claude.exe tai $claude"; exit 1 }

Write-Host "Fetch origin de tao worktree moi..."
git -C $repo fetch origin 2>$null

# 6 module dormant (da mount, chua bat) + 2 module parity. Tat ca tao worktree moi tu origin/main.
$lanes = @(
  @{ m = "meetings"   },
  @{ m = "goals"      },
  @{ m = "assets"     },
  @{ m = "tables"     },
  @{ m = "booking"    },
  @{ m = "delegation" },
  @{ m = "requests"   },
  @{ m = "tasks"      }
)

$opened = 0
foreach ($l in $lanes) {
  $path   = "D:\code banqlda\clonebase-$($l.m)"
  $branch = "module/$($l.m)"
  if (-not (Test-Path $path)) {
    Write-Host "Tao worktree $path (nhanh $branch)..."
    git -C $repo worktree add $path -b $branch origin/main 2>$null
    if (-not (Test-Path $path)) { git -C $repo worktree add $path $branch 2>$null }
  }
  if (-not (Test-Path $path)) { Write-Host "BO QUA $($l.m): khong tao duoc worktree $path"; continue }

  $prompt = "Ban la phien Lane B backend module $($l.m) cua CloneBase. Doc platform-rust/docs/song-song/HANG-DOI.md muc 'WAVE 5 (14/12)' lay dung viec module $($l.m): dua qua GATE = tests/contract/$($l.m) 100 phan tram qua cong + kiem-tuyen-gateway.mjs sach cho $($l.m) + events.emit o create/update/delete. Rieng requests va tasks lam full parity vs Node server/modules truoc. Dat GATE thi ghi dong 'GATE $($l.m) dat' vao HANG-DOI va bao Nen; KHONG tu sua main.rs/.env/PORTED_MODULES vi Nen moi la nguoi bat. Chi sua file module cua minh, migration danh so tu 0029 neu that su them bang. Rebase origin/main truoc. Theo GIAO THUC XONG VIEC, chay lien tuc toi het usage limit; vuong thi ghi [~ treo] roi sang muc ke. Tuan thu CLAUDE.md: kiem quyen 2 lop, admin khong vuot quyen, khong PII/secret len Git."

  $inner = "Set-Location `"$path`"; Write-Host '=== WAVE5 lane: $($l.m) ==='; & `"$claude`" --dangerously-skip-permissions `"$prompt`""
  $enc = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($inner))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-EncodedCommand", $enc)
  $opened++
  Start-Sleep -Milliseconds 800
}

Write-Host ""
Write-Host "Da mo $opened terminal WAVE 5. Xong module nao, phien do push nhanh module/<ten> + bao Nen gop/bat."
