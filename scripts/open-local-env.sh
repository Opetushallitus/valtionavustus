#!/usr/bin/env bash
set -o errexit -o nounset -o pipefail
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/common-functions.sh"

function main {
  local -r host="http://127.0.0.1"
  local -ra urls=(
    "${host}:8080/avustushaku/1/"
    "${host}:8081/"
    "${host}:8025/"
    "${host}:42080/__admin/docs"
  )

  require_command curl
  if ! curl --silent --fail --max-time 5 "${host}:8081/api/healthcheck" > /dev/null; then
    fatal "Local backend unavailable. Run 'task start-local-env' and wait for startup."
  fi

  if [[ "${OSTYPE}" == darwin* ]]; then
    require_command open
    if [[ -n "${BROWSER:-}" ]]; then
      open -a "${BROWSER}" "${urls[@]}"
    else
      open "${urls[@]}"
    fi
  else
    require_command xdg-open
    local url
    for url in "${urls[@]}"; do
      xdg-open "${url}"
    done
  fi
}

main
