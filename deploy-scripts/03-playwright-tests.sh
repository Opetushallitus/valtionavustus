#!/usr/bin/env bash
set -o errexit -o nounset -o pipefail

# shellcheck source=../scripts/common-functions.sh
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/../scripts/common-functions.sh"

# shellcheck source=./deploy-functions.sh
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/deploy-functions.sh"

export COMPOSE_PROFILES=multiple-backends
trap clean EXIT

readonly RESULTS_DIR="$repo/playwright-results"
compose="docker-compose -f docker-compose.yml -f docker-compose-playwright.yml"
readonly PLAYWRIGHT_NETWORK="valtionavustus-playwright_default"

function clean {
  if [[ $? -ne 0 ]]; then
    $compose logs --tail 80 cdn va-1 va-2 || true
  fi
  $compose down
}

function main {
  start_gh_actions_group "Setup"
  require_command docker
  require_docker_compose
  require_built_image
  require_built_frontend
  end_gh_actions_group

  mkdir -p "$RESULTS_DIR"
  export VA_SERVER_IMAGE="$image_tag"
  info "Using $image_tag"

  start_gh_actions_group "Pull and build images required for playwright tests"
  docker build -t playwright-image -f Dockerfile.playwright-test-runner --build-arg "PLAYWRIGHT_VERSION=${PLAYWRIGHT_VERSION}" .
  end_gh_actions_group

  start_gh_actions_group "Start services and configure Floci CloudFront and ALB"
  $compose up --no-build --wait --wait-timeout 180 cdn
  end_gh_actions_group

  start_gh_actions_group "run playwright tests"
  docker run --rm --network "$PLAYWRIGHT_NETWORK" \
  -v "$RESULTS_DIR":/playwright-results\
  --init \
  --ipc=host \
  --env TZ='Europe/Helsinki'\
  --env VIRKAILIJA_URL=http://virkailija.valtionavustukset.test:4566\
  --env HAKIJA_URL=http://hakija.valtionavustukset.test:4566\
  --env API_MOCK_URL=http://api-mock:8080\
  --env FAKESMTP_URL=http://fakesmtp:8025\
  --env PLAYWRIGHT_MULTIPLE_BACKENDS=true \
  --env HEADLESS=true \
  --env PLAYWRIGHT_WORKERS="${PLAYWRIGHT_WORKERS:-5}"\
  --env PLAYWRIGHT_RETRIES=2\
  --env PLAYWRIGHT_SHARD="${PLAYWRIGHT_SHARD-}"\
  --env PLAYWRIGHT_SHARDS_AMOUNT="${PLAYWRIGHT_SHARDS_AMOUNT-}"\
  --env GITHUB_SHA \
  --env GITHUB_SERVER_URL \
  --env GITHUB_REPOSITORY \
  --env GITHUB_RUN_ID \
  playwright-image \
  "$@"

  end_gh_actions_group
}

main "$@"

