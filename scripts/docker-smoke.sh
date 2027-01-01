#!/bin/sh
# Boots an OWUI Monitor image against a PostgreSQL listening on 127.0.0.1:5432
# and checks the main flows. Usage: scripts/docker-smoke.sh <image>
set -eu

IMAGE="$1"
BASE=http://127.0.0.1:3000
NAME="owui-smoke-$$"

cleanup() {
    docker logs "$NAME" 2>&1 | tail -n 50 || true
    docker rm -f "$NAME" > /dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
    echo "SMOKE FAIL: $1" >&2
    exit 1
}

docker run -d --name "$NAME" --network host \
    -e POSTGRES_HOST=127.0.0.1 -e POSTGRES_PORT=5432 \
    -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=ci \
    -e POSTGRES_DATABASE=owui_ci \
    -e API_KEY=ci-key -e ACCESS_TOKEN=ci-token -e INIT_BALANCE=5 \
    -e OPENWEBUI_DOMAIN=http://127.0.0.1:9 \
    "$IMAGE" > /dev/null

ready=""
for _ in $(seq 1 60); do
    if curl -fs --max-time 5 "$BASE/token" -o /dev/null; then
        ready=1
        break
    fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" != "true" ]; then
        fail "container exited during startup"
    fi
    sleep 2
done
[ -n "$ready" ] || fail "app did not answer within 120 s"

uid=$(docker exec "$NAME" id -u)
case "$uid" in
    '' | *[!0-9]*) fail "could not read container uid" ;;
esac
[ "$uid" -gt 0 ] || fail "container runs as root"

csp=$(curl -fsS --max-time 10 -D - -o /dev/null "$BASE/token" |
    tr -d '\r' | grep -i '^content-security-policy:' | cut -d: -f2- | sed 's/^ *//')
[ -n "$csp" ] || fail "missing Content-Security-Policy header"

post() {
    curl -fsS --max-time 20 -X POST "$BASE$1" \
        -H "Authorization: Bearer $2" -H "Content-Type: application/json" -d "$3"
}

inlet=$(post /api/v1/inlet ci-key '{"user":{"id":"u1","name":"CI"},"body":{"model":"m"}}')
echo "$inlet" | node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"))
    if (d.success !== true || d.balance !== 5) { console.error(d); process.exit(1) }
' || fail "inlet did not return balance 5"

outlet=$(post /api/v1/outlet ci-key '{"user":{"id":"u1","name":"CI"},"body":{"model":"m","messages":[{"role":"user","content":"oi"},{"role":"assistant","content":"ola","usage":{"prompt_tokens":10,"completion_tokens":5}}]},"images":{"keys":["k1"]}}')
echo "$outlet" | node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"))
    if (d.success !== true || d.inputTokens !== 10 || d.outputTokens !== 5 || d.imageCount !== 1) { console.error(d); process.exit(1) }
' || fail "outlet did not bill the message"

users=$(curl -fsS --max-time 10 "$BASE/api/v1/users?search=CI" -H "Authorization: Bearer ci-token")
echo "$users" | node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"))
    if (!d.users || !d.users.some((u) => u.id === "u1")) { console.error(d); process.exit(1) }
' || fail "user list does not contain u1"

code=$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' "$BASE/api/v1/users")
[ "$code" = "401" ] || fail "dashboard route without token returned $code"

echo "SMOKE OK ($IMAGE)"
