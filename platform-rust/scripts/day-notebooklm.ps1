<#
  day-notebooklm.ps1 — Đẩy MỘT nguồn tri thức (markdown) lên NotebookLM
  "banqldabinhquoi.com — Tri thức dự án". Dùng cho mọi AI/phiên: mỗi khi làm xong
  một việc đáng kể, chạy script này để cập nhật kho tri thức chung.

  ⛔ LỆNH THƯỜNG TRỰC — TUYỆT ĐỐI KHÔNG đẩy lên NotebookLM:
     PII người dân, token, secret, mật khẩu. Chỉ đẩy nội dung NGHIỆP VỤ/KIẾN TRÚC.
     Người/AI gọi script chịu trách nhiệm nội dung file không chứa dữ liệu nhạy cảm.

  Cách dùng:
     powershell -ExecutionPolicy Bypass -File platform-rust\scripts\day-notebooklm.ps1 `
        -Title "Tieu de nguon" -File duong_dan_file.md

  Token lấy tự động qua gcloud (tự làm mới bằng refresh token đã đăng nhập; KHÔNG lưu
  trong script). Nếu lỗi token → đăng nhập lại:
     gcloud auth application-default login --client-id-file=<client.json> `
        --scopes="https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/notebook"
#>
param(
  [Parameter(Mandatory = $true)][string]$Title,
  [Parameter(Mandatory = $true)][string]$File
)
$ErrorActionPreference = 'Stop'

$notebookId = 'de23781a-d849-4590-b645-8b1e7eaac506'
$project    = 'notebooklm-banqlda'
$gcloud     = Join-Path $env:LOCALAPPDATA 'Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd'

if (-not (Test-Path $File)) { Write-Error "Khong thay file: $File"; exit 2 }
if (-not (Test-Path $gcloud)) { Write-Error "Khong thay gcloud tai $gcloud"; exit 2 }

# 1) Lấy access token (tự làm mới; KHÔNG in token ra màn hình).
$tok = (& $gcloud auth application-default print-access-token 2>$null | Out-String).Trim()
if (-not $tok -or $tok -like 'ERROR*' -or $tok.Length -lt 40) {
  Write-Warning "[NotebookLM best-effort] Khong lay duoc token (het han/chua dang nhap) - BO QUA, van tiep tuc. Tri thuc da luu o git/Obsidian. Dang nhap lai gcloud khi can (xem dau script)."
  exit 0
}

# 2) Dựng body JSON (UTF-8 không BOM; content phải là CHUỖI, không object).
$md  = [IO.File]::ReadAllText((Resolve-Path $File), [Text.Encoding]::UTF8)
$obj = [ordered]@{ displayName = $Title; textContent = [ordered]@{ content = [string]$md } }
$json = $obj | ConvertTo-Json -Depth 6 -Compress
$tmp = [IO.Path]::GetTempFileName()
[IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))

# 3) POST qua curl.exe (--data-binary để giữ UTF-8).
try {
  $resp = curl.exe -s -w "`nHTTP:%{http_code}" -X POST `
    "https://notebook.googleapis.com/v1/notebooks/$notebookId/sources" `
    -H "Authorization: Bearer $tok" `
    -H "x-goog-user-project: $project" `
    -H "Content-Type: application/json; charset=utf-8" `
    --data-binary "@$tmp" --max-time 60
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}

Write-Output $resp
if ($resp -match 'HTTP:200') {
  Write-Output "OK - da day nguon '$Title' len NotebookLM."
}
elseif ($resp -match 'HTTP:400') {
  Write-Warning "[NotebookLM best-effort] HTTP 400 - notebook co the da DAY (tran 50 nguon/notebook). Can don/gop nguon qua giao dien web NotebookLM. BO QUA, van tiep tuc (tri thuc da o git/Obsidian)."
  exit 0
}
else {
  Write-Warning "[NotebookLM best-effort] Day khong thanh cong (xem phan hoi tren). BO QUA, van tiep tuc (tri thuc da o git/Obsidian)."
  exit 0
}
