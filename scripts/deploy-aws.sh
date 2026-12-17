#!/bin/bash
# 把目前 commit 的 geo-check 部署到公司 AWS 主機（2026-12-17 從 Railway 搬過來）
# 用法：在 repo 根目錄跑 ./scripts/deploy-aws.sh（加 --test 只在備用埠試跑，不換線上）
# 只部署已 commit 的內容；本機還沒 commit 的改動不會上線
# 主機位址放在 ~/.config/stack-aws-host（這個 repo 是公開的，不寫在這裡）
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=$(cat ~/.config/stack-aws-host)
TAG=$(git rev-parse --short HEAD)
IMG="geocheck:$TAG"
MODE=${1:-}
[ -z "$(git status --porcelain)" ] || echo "提醒：有還沒 commit 的改動，這次不會上線"
docker info >/dev/null 2>&1 || colima start

# 連不進主機多半是公司對外 IP 變了：到 AWS 安全群組 launch-wizard-1 放行新 IP 的 22 埠
ssh -o ConnectTimeout=15 "$HOST" true || { echo "連不進 AWS，目前對外 IP：$(curl -s https://checkip.amazonaws.com)"; exit 1; }

if ! ssh "$HOST" "sudo docker image inspect $IMG >/dev/null 2>&1"; then
  WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
  git archive HEAD | tar x -C "$WORK"
  docker build --platform linux/arm64 -t "$IMG" "$WORK"
  docker save "$IMG" | gzip | ssh "$HOST" 'gunzip | sudo docker load'
fi

ssh "$HOST" "IMG=$IMG MODE=$MODE bash -s" <<'R'
set -euo pipefail
# geo-net 裡只有 geocheck 跟它的資料庫 geo-postgres（資料庫沒有對外開埠）
OPT="--network geo-net --init --restart unless-stopped --memory 1200m --shm-size 256m --log-opt max-size=10m --log-opt max-file=3 --env-file /home/admin/apps/geocheck/.env"
ok() { for i in $(seq 1 30); do [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/")" = 200 ] && return 0; sleep 1; done; return 1; }
# 先在備用埠試跑，不正常就不換
sudo docker rm -f geocheck-test >/dev/null 2>&1 || true
sudo docker run -d --name geocheck-test $OPT -p 127.0.0.1:3094:3000 "$IMG" >/dev/null
if ! ok 3094; then sudo docker logs --tail 30 geocheck-test; sudo docker rm -f geocheck-test >/dev/null; echo "新版跑不起來，線上沒動"; exit 1; fi
if [ "$MODE" = --test ]; then echo "試跑中：127.0.0.1:3094（$IMG）"; exit 0; fi
sudo docker rm -f geocheck-test >/dev/null
OLD=$(sudo docker inspect -f '{{.Config.Image}}' geocheck 2>/dev/null || true)
sudo docker rm -f geocheck >/dev/null 2>&1 || true
sudo docker run -d --name geocheck $OPT -p 127.0.0.1:3004:3000 "$IMG" >/dev/null
if ! ok 3004; then
  sudo docker rm -f geocheck >/dev/null
  [ -n "$OLD" ] && sudo docker run -d --name geocheck $OPT -p 127.0.0.1:3004:3000 "$OLD" >/dev/null
  echo "新版異常，已退回 $OLD"; exit 1
fi
# 只留現在這版跟上一版，其他 geocheck 映像清掉
sudo docker images geocheck --format '{{.Repository}}:{{.Tag}}' | grep -vxF -e "$IMG" -e "${OLD:-none}" | xargs -r sudo docker rmi >/dev/null || true
echo "已換成 $IMG"
R
