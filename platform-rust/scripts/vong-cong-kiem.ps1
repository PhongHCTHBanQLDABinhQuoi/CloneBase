<#
  vong-cong-kiem.ps1 — chay CA 34 bo hop dong theo vong, lien tuc, ghi ket qua ra tep.

  Khong can ai duyet buoc nao: day la mot kich ban thuan, khong phai mot tac tu.
  Moi vong: git pull --rebase, dung lai, roi chay lan luot tung nhom bo (ca hai luot
  cong Rust va -NodeControl). Bo nao LOI thi dan nguyen phan loi trong log cua bo do.

  Chay:  .\scripts\vong-cong-kiem.ps1
  Dung:  Ctrl-C
#>
$ErrorActionPreference = 'Continue'
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location $Repo
$Ra = Join-Path (Split-Path -Parent (Split-Path -Parent $Repo)) 'giao-viec-terminal\ket-qua-cong-kiem.md'
$Nhom = @(
  'admin,apps,assets,attendance',
  'automation,citizen,core,dashboard',
  'delegation,dinh-tuyen,docs-esign,drive',
  'goals,hrm,ipm-gpmb,kpi',
  'kpi-goals,meetings,meetings-booking,news-drive-chat',
  'nhan-khuon,onboarding,payroll,portal',
  'recruit-training,requests,requests-workflow,tables',
  'tables-automation,tables-quyen,tao-co-quan,tasks',
  'timeoff-attendance,training'
)
$vong = 0
while ($true) {
  $vong++
  $batDau = Get-Date
  Add-Content -Encoding utf8 $Ra "`n## Vong $vong — bat dau $($batDau.ToString('yyyy-MM-dd HH:mm:ss'))`n"
  & git pull --rebase 2>&1 | Out-Null
  & .\build.ps1 build -p platform-web 2>&1 | Select-String -Pattern '^error' -Context 0,6 | ForEach-Object {
    Add-Content -Encoding utf8 $Ra ('    DUNG HONG: ' + $_.ToString())
  }
  foreach ($bo in $Nhom) {
    foreach ($luot in @('rust', 'node')) {
      $tep = Join-Path $env:TEMP ("vong-$vong-" + ($bo -replace ',', '_') + "-$luot.txt")
      if ($luot -eq 'rust') {
        & .\scripts\gate-mod.ps1 -Suites ($bo -split ',') -NodePort 4331 -RustPort 4332 2>&1 | Out-File -Encoding utf8 $tep
      } else {
        & .\scripts\gate-mod.ps1 -Suites ($bo -split ',') -NodeControl -NodePort 4333 -RustPort 4334 2>&1 | Out-File -Encoding utf8 $tep
      }
      $dong = Get-Content $tep | Select-String -Pattern '^  (ĐẠT|LỖI)'
      foreach ($d in $dong) { Add-Content -Encoding utf8 $Ra ("- [$luot] " + $d.ToString().Trim()) }
      # Bo nao loi: dan nguyen cac dong loi trong log cua bo do.
      $thuMuc = Get-ChildItem (Join-Path $env:TEMP 'qtdh-contract-logs') -Directory -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if ($thuMuc -and ($dong -match 'LỖI')) {
        foreach ($lg in (Get-ChildItem $thuMuc.FullName -Filter '*.log' -ErrorAction SilentlyContinue)) {
          $loi = Get-Content $lg.FullName | Select-String -Pattern '^LỖI|✗' | Select-Object -First 20
          if ($loi) {
            Add-Content -Encoding utf8 $Ra ("  chi tiet " + $lg.Name + ':')
            foreach ($l in $loi) { Add-Content -Encoding utf8 $Ra ('    ' + $l.ToString().Trim()) }
          }
        }
      }
    }
  }
  $phut = [int]((Get-Date) - $batDau).TotalMinutes
  Add-Content -Encoding utf8 $Ra "`nVong $vong xong sau $phut phut.`n"
}
