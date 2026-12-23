# watch-lanes.ps1 - theo doi 7 lane WAVE 8.3 (CHI DOC, khong dung git), lam moi moi 20s.
# Chay: powershell -NoProfile -ExecutionPolicy Bypass -File <duong-dan>\watch-lanes.ps1
$lanes = 'booking','esign','goals','requests','docs','chat','tables'
while ($true) {
  Clear-Host
  Write-Host ("=== WAVE 8.3 - 7 lane @ " + (Get-Date -Format 'HH:mm:ss') + " ===") -ForegroundColor Cyan
  foreach ($m in $lanes) {
    $wt  = "D:\code banqlda\clonebase-$m"
    $head = git -C $wt log -1 --pretty=format:'%h %s' 2>$null
    if (-not $head) { $head = '(?)' }
    $exe = "$wt\target-$m\debug\platform-web.exe"
    if (Test-Path $exe) { $b = 'exe ' + (Get-Item $exe).LastWriteTime.ToString('MM-dd HH:mm') } else { $b = 'chua co exe   ' }
    $report = "$wt\rust\app-cases\replay-report.md"
    $gate = ''
    if (Test-Path $report) {
      $line = Select-String -Path $report -Pattern 'cases passed|PASS|FAIL' -ErrorAction SilentlyContinue | Select-Object -Last 1
      if ($line) { $gate = '| ' + ($line.Line.Trim() -replace '\s+',' ') }
    }
    ("{0,-9} | {1} | {2} {3}" -f $m, $b, $head, $gate) | Write-Host
  }
  $rc = (Get-Process -Name rustc -ErrorAction SilentlyContinue | Measure-Object).Count
  $cg = (Get-Process -Name cargo -ErrorAction SilentlyContinue | Measure-Object).Count
  Write-Host ("-- rustc dang chay: {0} | cargo: {1} (khoa cho toi da ~2 build) --" -f $rc, $cg) -ForegroundColor DarkGray
  Start-Sleep 20
}
