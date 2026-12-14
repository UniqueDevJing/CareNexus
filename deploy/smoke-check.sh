#!/usr/bin/env bash
# CareNexus 部署冒烟检查（只读，不写任何业务数据）。
#
# 用法：
#   deploy/smoke-check.sh [BASE_URL]
#   BASE_URL=http://182.92.240.104 deploy/smoke-check.sh
#
# BASE_URL 为站点源（scheme://host[:port]，可带路径前缀），默认 http://127.0.0.1。
# 检查项：
#   1. 前端入口 GET {BASE}/CareNexus/ 返回 200 且包含 SPA 根节点；
#   2. 后端健康 GET {BASE}/v2/actuator/health 返回 200 且 status=UP（可经 HEALTH_PATH 覆盖）；
#   3. 登录页前置 GET {BASE}/v2/api/auth/csrf 返回 200（登录页可达的后端证据）。
# 任一失败打印 FAIL 并以非零码退出；全部通过退出 0。
set -u

BASE_URL="${1:-${BASE_URL:-http://127.0.0.1}}"
BASE_URL="${BASE_URL%/}"
HEALTH_PATH="${HEALTH_PATH:-/v2/actuator/health}"
TIMEOUT="${SMOKE_TIMEOUT:-10}"
failures=0

# fetch <url>：输出 "HTTP状态码<TAB>响应体"，curl 失败时状态码为 000。
fetch() {
    local url="$1" body code
    body="$(curl -sS -m "$TIMEOUT" -w $'\n%{http_code}' "$url" 2>/dev/null)" || true
    code="${body##*$'\n'}"
    body="${body%$'\n'*}"
    if [ -z "$code" ] || [ "$code" = "$body" ]; then code="000"; body=""; fi
    printf '%s\t%s' "$code" "$body"
}

check() {
    local name="$1" url="$2" expect="$3"
    local result code body
    result="$(fetch "$url")"
    code="${result%%$'\t'*}"
    body="${result#*$'\t'}"
    if [ "$code" = "200" ] && printf '%s' "$body" | grep -q "$expect"; then
        echo "PASS ${name} (${url} -> 200)"
    else
        echo "FAIL ${name} (${url} -> ${code}, 期望 200 且包含 '${expect}')"
        failures=$((failures + 1))
    fi
}

check "前端入口" "${BASE_URL}/CareNexus/" 'id="root"'
check "后端健康" "${BASE_URL}${HEALTH_PATH}" '"status":"UP"'
check "登录页前置(csrf)" "${BASE_URL}/v2/api/auth/csrf" '"code":200'

if [ "$failures" -ne 0 ]; then
    echo "冒烟检查失败：${failures} 项未通过（BASE_URL=${BASE_URL}）" >&2
    exit 1
fi
echo "冒烟检查全部通过（BASE_URL=${BASE_URL}）"
