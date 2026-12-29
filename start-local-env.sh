#!/usr/bin/env bash
set -o errexit -o nounset -o pipefail
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/scripts/common-functions.sh"

# Show help if requested
if [[ "${1:-}" == "-h" ]] || [[ "${1:-}" == "--help" ]]; then
  echo "Usage: $0 [--uberjar]"
  echo ""
  echo "Start local development environment"
  echo ""
  echo "Options:"
  echo "  --uberjar    Use production uberjar build (slower, no hot-reload)"
  echo "  (default)    Use lein with hot-reload (fast iteration)"
  exit 0
fi

export REVISION=${revision}
readonly local_compose="docker compose -f docker-compose.yml -f docker-compose.local-dev.yml"
readonly all_modes="$local_compose --profile uberjar"

if [[ "${1:-}" == "--uberjar" ]]; then
  echo "Starting with uberjar (production build)..."
  readonly compose="$all_modes"
  readonly backend=va-uberjar other_backend=va
else
  echo "Starting with lein (hot-reload enabled)..."
  readonly compose="$local_compose"
  readonly backend=va other_backend=va-uberjar
fi

function stop() {
  # Include a stopped uberjar container left by an interrupted session.
  $all_modes down --remove-orphans || true
}

function init {
  require_command tmux
  require_docker

  # Both modes answer to the same name on the load balancer's network.
  local running
  running=$($all_modes ps --quiet "$other_backend")
  if [[ -n "$running" ]]; then
    fatal "$other_backend is running. Close the other local session before starting $backend.
If the session was interrupted, run: $all_modes stop $other_backend"
  fi
  mkdir -p "$repo/tmp"
  echo "${revision}" > "$repo/tmp/version.txt"
}

function rename_panes_to_match_the_script_they_run {
  tmux select-pane -t 0 -T run_database
  tmux select-pane -t 1 -T run_playwright
  tmux select-pane -t 2 -T run_frontend
  tmux select-pane -t 3 -T run_hakija_server
  tmux select-pane -t 4 -T run_fakesmtp
  tmux select-pane -t 5 -T run_maksatuspalvelu
  tmux select-pane -t 6 -T run_api_mock
}

init
trap stop EXIT

$compose create --build -- "$backend" db fakesmtp maksatuspalvelu api-mock

session="valtionavustus"

tmux kill-session -t $session || true
tmux start-server
tmux new-session -d -s $session -c "$repo"
tmux set-option -t $session pane-border-status top

tmux splitw -h
tmux splitw -h

readonly up_cmd="$compose up --no-log-prefix --build"

tmux select-pane -t 0
tmux send-keys "$up_cmd db" C-m

tmux splitw -v
tmux select-pane -t 1
tmux send-keys "$repo/scripts/watch_playwright_types.sh" C-m

tmux splitw -v
tmux select-pane -t 2
tmux send-keys "$repo/scripts/run_frontend.sh" C-m

tmux select-pane -t 3
tmux send-keys "NODE_VERSION=${NODE_VERSION} REVISION=${REVISION} $up_cmd $backend" C-m

tmux select-pane -t 4
tmux send-keys "$up_cmd fakesmtp" C-m

tmux splitw
tmux select-pane -t 5
tmux send-keys "$up_cmd maksatuspalvelu" C-m

tmux splitw
tmux select-pane -t 6
tmux send-keys "$up_cmd api-mock" C-m

rename_panes_to_match_the_script_they_run

tmux select-pane -t 0
tmux attach-session -t $session
