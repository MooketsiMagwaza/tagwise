#!/usr/bin/env bash
# Run only on a disposable CI runner. No host filesystem collector required.
set -euo pipefail
export GF_SECURITY_ADMIN_PASSWORD
GF_SECURITY_ADMIN_PASSWORD=$(openssl rand -hex 24)
docker network create tagwise-dev-app
monitor() { docker compose -f docker/observability/docker-compose.observability.yml "$@"; }
monitor up -d --wait --wait-timeout 150 prometheus grafana tempo otel-collector
curl --retry 12 --retry-delay 3 --retry-all-errors -fsS http://127.0.0.1:3029/api/health
grafana() { curl --retry 6 --retry-all-errors --retry-delay 2 -fsS -u "admin:$GF_SECURITY_ADMIN_PASSWORD" "http://127.0.0.1:3029/api/$1"; }
grafana dashboards/uid/tagwise-api-health | jq -e '.dashboard.uid == "tagwise-api-health"'
grafana datasources/uid/tagwise-tempo | jq -e '.type == "tempo"'
for i in {1..20}; do
  if curl -fsS 'http://127.0.0.1:9096/api/v1/query?query=up%7Bjob%3D%22prometheus%22%7D' | jq -e '.data.result[0].value[1] == "1"'; then
    test "$(docker inspect -f '{{.State.Status}}' tagwise-otel-collector)" = running
    test "$(docker inspect -f '{{.State.Status}}' tagwise-tempo)" = running
    exit 0
  fi
  sleep 2
done
exit 1
