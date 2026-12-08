# Dung han BAN DUNG THU dang chay nen (tien trinh giam sat + may chu cong 8080).
$root   = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root 'data-demo\logs'
$pidFile = Join-Path $logDir 'giam-sat.pid'
if (Test-Path $pidFile) {
  $wpid = [int](Get-Content $pidFile -TotalCount 1)
  $w = Get-CimInstance Win32_Process -Filter "ProcessId = $wpid" -ErrorAction SilentlyContinue
  if ($w -and $w.CommandLine -match 'chay-ban-dung-thu-nen') {
    Stop-Process -Id $wpid -Force -ErrorAction SilentlyContinue
    Write-Output "Da dung tien trinh giam sat (PID $wpid)"
  }
  Remove-Item $pidFile -ErrorAction SilentlyContinue
}
$c = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
foreach ($p in ($c | Select-Object -ExpandProperty OwningProcess -Unique)) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $p" -ErrorAction SilentlyContinue
  if ($proc -and $proc.CommandLine -match 'server\\index\.js') {
    Stop-Process -Id $p -Force -ErrorAction SilentlyContinue
    Write-Output "Da dung may chu ban dung thu (PID $p)"
  }
}
Add-Content -Path (Join-Path $logDir 'giam-sat.log') -Value ('[{0:yyyy-MM-dd HH:mm:ss}] Dung han theo yeu cau' -f (Get-Date)) -ErrorAction SilentlyContinue
