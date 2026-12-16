#!/bin/bash
# ra-check.sh <module> — GATE đối chiếu Node↔Rust bằng rust-anything cho 1 module.
#   record hành vi Node -> replay gateway Rust (bản sao DB seed) -> diff status/header/body.
# Chạy TRONG worktree của module (rust/app-cases cô lập theo checkout). Yêu cầu:
#   - platform-rust/scripts/ra/inputs/<module>.jsonl : các request cần kiểm (Cookie dùng qtdh_sid=__TOKEN__)
#   - (tùy) RA_EXE=<đường dẫn target-<m>\debug\platform-web.exe> để test BINARY bạn vừa build
# Dùng: RA_EXE="D:/.../target-booking/debug/platform-web.exe" bash platform-rust/scripts/ra/ra-check.sh booking
set -e
M="$1"; [ -z "$M" ] && { echo "dung: ra-check.sh <module>"; exit 2; }
cd "$(git rev-parse --show-toplevel)"   # gốc checkout hiện tại (worktree)
RAEXE="C:/Users/ADMIN/.cargo/bin/rust-anything.exe"
RA="platform-rust/scripts/ra"
echo "[ra-check] seed (neu thieu)..."
powershell -NoProfile -ExecutionPolicy Bypass -File "$RA/seed-db.ps1"
TOKEN="$(cat "$RA/seed/token.txt")"
SRC="$RA/inputs/$M.jsonl"
[ -f "$SRC" ] || { echo "[ra-check] THIEU $SRC — hay viet cac request cua module (Cookie: qtdh_sid=__TOKEN__)"; exit 2; }
TMP="$RA/.$M-inputs.jsonl"
sed "s/__TOKEN__/$TOKEN/g" "$SRC" > "$TMP"
rm -rf rust/app-cases
echo "[ra-check] record (Node)..."
"$RAEXE" app record . --http --name qtdh --inputs "$TMP" --no-traps --ready-timeout 150 \
  --normalize timestamps --normalize json --normalize 'sid=qtdh_sid=[A-Za-z0-9_-]+' --normalize 'etag=W/"[^"]+"' --timeout 90 \
  -- powershell -NoProfile -ExecutionPolicy Bypass -File "$RA/orig-node.ps1"
# ETag (Express) + Set-Cookie (gia han phien) la ha tang HTTP, khong phai logic module -> bo khoi so sanh.
sed -i '/^etag = /d' rust/app-cases/http/*.toml
perl -0pi -e 's/^set-cookie = .*\n//mg; s/"header set-cookie",?\s*//g; s/,(\s*\])/$1/g; s/^\s*literal = \[\s*\]\n//mg' rust/app-cases/http/*.toml
echo "[ra-check] replay (Rust${RA_EXE:+ = $RA_EXE})..."
"$RAEXE" app replay . --build 'powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust/scripts/ra/build-rust.ps1' --timeout 90
echo "[ra-check] report: rust/app-cases/replay-report.md"
