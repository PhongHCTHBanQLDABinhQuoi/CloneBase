<#
  tong-hop-tri-thuc.ps1 - Gom TOAN BO tri thuc markdown (Obsidian vault + docs repo) ve MOT FILE
  TONG DUY NHAT: TRI-THUC-TONG-HOP.md. Chay tay hoac theo lich hang ngay (Task Scheduler).

  Y tuong: NotebookLM gioi han 50 nguon/notebook -> KHONG day moi viec 1 nguon nua. Thay vao do:
  kho chinh = git + Obsidian; moi ngay gom tat ca .md tri thuc ve 1 file tong (ghi vao ca vault lan
  repo), commit+push git. NotebookLM chi best-effort khi dung -NotebookLM (va chi nen sau khi da don).

  KHONG chua PII/secret: chi gom cac .md tri thuc; BO chat-logs tho (chi liet ke o phu luc),
  BO upload/ nhi phan, .git, node_modules, target.

  Luu y: moi chuoi trong MA NGUON deu ASCII (PowerShell 5.1 doc .ps1 khong-BOM theo ANSI se vo
  neu co dau tieng Viet). Noi dung tieng Viet day du van co vi doc tu file bang UTF-8.

  Dung:
    powershell -ExecutionPolicy Bypass -File tong-hop-tri-thuc.ps1 -Push
    powershell -ExecutionPolicy Bypass -File tong-hop-tri-thuc.ps1 -Push -NotebookLM
#>
param(
  [string]$Vault    = 'D:\code banqlda\notebooklm-nguon-banqlda',
  [string]$RepoDocs = 'D:\code banqlda\CloneBase\platform-rust\docs',
  [string]$RepoRoot = 'D:\code banqlda\CloneBase',
  [string]$OutName  = 'TRI-THUC-TONG-HOP.md',
  [switch]$Push,
  [switch]$NotebookLM
)
$ErrorActionPreference = 'Stop'
$today = Get-Date -Format 'yyyy-MM-dd HH:mm'

function Collect($root) {
  if (-not (Test-Path $root)) { return @() }
  Get-ChildItem -Path $root -Recurse -File -Filter *.md -ErrorAction SilentlyContinue |
    Where-Object {
      $_.Name -ne $OutName -and
      $_.FullName -notmatch '\\chat-logs\\' -and
      $_.FullName -notmatch '\\upload\\' -and
      $_.FullName -notmatch '\\node_modules\\' -and
      $_.FullName -notmatch '\\\.git\\' -and
      $_.FullName -notmatch '\\target\\'
    } | Sort-Object FullName
}

$docs = @(); $docs += Collect $Vault; $docs += Collect $RepoDocs
$sb = [System.Text.StringBuilder]::new()
[void]$sb.AppendLine("# TRI THUC TONG HOP - banqldabinhquoi.com / CloneBase")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("> File **TONG DUY NHAT**, tu dong gom tu Obsidian vault + docs repo. Cap nhat: **$today**.")
[void]$sb.AppendLine("> Kho chinh = **git + Obsidian**. KHONG chua PII/secret. Nhat ky chat tho chi liet ke o phu luc.")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Chi muc ($($docs.Count) tai lieu)")
[void]$sb.AppendLine("")
foreach ($d in $docs) {
  $m = $d.LastWriteTime.ToString('yyyy-MM-dd')
  [void]$sb.AppendLine("- **$($d.BaseName)** -- ``$($d.FullName)`` (sua $m)")
}
[void]$sb.AppendLine("")
[void]$sb.AppendLine("---")
[void]$sb.AppendLine("")

foreach ($d in $docs) {
  [void]$sb.AppendLine("## [DOC] $($d.BaseName)")
  [void]$sb.AppendLine("")
  [void]$sb.AppendLine("> Nguon: ``$($d.FullName)`` - sua $($d.LastWriteTime.ToString('yyyy-MM-dd HH:mm'))")
  [void]$sb.AppendLine("")
  try { [void]$sb.AppendLine([IO.File]::ReadAllText($d.FullName, [Text.Encoding]::UTF8)) }
  catch { [void]$sb.AppendLine("*(khong doc duoc file)*") }
  [void]$sb.AppendLine("")
  [void]$sb.AppendLine("---")
  [void]$sb.AppendLine("")
}

$chat = Join-Path $Vault 'chat-logs'
if (Test-Path $chat) {
  [void]$sb.AppendLine("## Phu luc -- Nhat ky chat (tho, chi liet ke, khong gom noi dung)")
  foreach ($c in (Get-ChildItem $chat -File -ErrorAction SilentlyContinue | Sort-Object Name)) {
    [void]$sb.AppendLine("- ``$($c.FullName)`` (sua $($c.LastWriteTime.ToString('yyyy-MM-dd')))")
  }
  [void]$sb.AppendLine("")
}

$out = $sb.ToString()
$enc = New-Object System.Text.UTF8Encoding($false)
$vaultOut = Join-Path $Vault $OutName
$repoOut  = Join-Path $RepoDocs $OutName
if (Test-Path $Vault) { [IO.File]::WriteAllText($vaultOut, $out, $enc); Write-Output "Da ghi: $vaultOut" }
[IO.File]::WriteAllText($repoOut, $out, $enc)
Write-Output "Da ghi: $repoOut ($($docs.Count) tai lieu, ~$([math]::Round($out.Length/1KB)) KB)"

if ($Push) {
  $ErrorActionPreference = 'Continue'   # git ghi canh bao ra stderr; dung Stop se tuong nham la loi
  Push-Location $RepoRoot
  git add -- "platform-rust/docs/$OutName" 2>&1 | Out-Null
  git commit -m "chore(tri-thuc): tong hop tu dong $today" 2>&1 | Out-Null
  git pull --rebase --autostash 2>&1 | Out-Null
  git push 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Output "Da commit+push file tong len git." }
  else { Write-Warning "[git best-effort] push co the chua xong (LASTEXITCODE=$LASTEXITCODE) - bo qua, tri thuc van o dia." }
  Pop-Location
}

if ($NotebookLM) {
  $here = Split-Path -Parent $MyInvocation.MyCommand.Path
  & (Join-Path $here 'day-notebooklm.ps1') -Title "TRI THUC TONG HOP $today" -File $repoOut
}
