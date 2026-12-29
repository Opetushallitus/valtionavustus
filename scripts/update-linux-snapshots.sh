#!/usr/bin/env bash
set -o errexit -o nounset -o pipefail

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/common-functions.sh"

export REVISION=${revision}
export COMPOSE_PROFILES=single-backend
# Keep the packaged server separate from the local hot-reload image.
export VA_SERVER_IMAGE=valtionavustus-playwright:local

compose="docker-compose -f docker-compose.yml -f docker-compose-playwright.yml"

function cleanup {
  local -r status=$?
  if [[ "$status" -ne 0 ]]; then
    $compose logs --tail 80 va va-1 cas || true
  fi
  echo "Cleaning up..."
  $compose down
}

trap cleanup EXIT

echo "Building playwright Docker image..."
docker build -t playwright-image -f Dockerfile.playwright-test-runner --build-arg "PLAYWRIGHT_VERSION=${PLAYWRIGHT_VERSION}" .

echo "Building VA service image..."
$compose build va-1

echo "Starting services..."
$compose up --no-build --wait --wait-timeout 180 va

echo "Updating snapshots in Linux container..."
echo "Running snapshot tests only:"
echo "  - hakulomake/look-and-feel.test.ts"
echo "  - ruotsinkielinen-hakija-paatos.test.ts"
echo "  - hakemuksen-arviointi/paatos.liitteet.test.ts"
echo "  - jotpa/jotpa-hakemuksen-tayttaminen.test.ts"
echo ""

docker run --rm --network valtionavustus-playwright_default \
  -v "$(pwd)/playwright-results":/playwright-results \
  -v "$(pwd)/playwright":/playwright \
  --init --ipc=host \
  --env TZ='Europe/Helsinki' \
  --env VIRKAILIJA_HOSTNAME=va \
  --env HAKIJA_HOSTNAME=va \
  --env API_MOCK_URL=http://api-mock:8080 \
  --env FAKESMTP_URL=http://fakesmtp:8025 \
  --env PLAYWRIGHT_CAS=true \
  --env HEADLESS=true \
  --entrypoint /usr/bin/npx \
  playwright-image \
  playwright test \
  hakulomake/look-and-feel.test.ts \
  ruotsinkielinen-hakija-paatos.test.ts \
  hakemuksen-arviointi/paatos.liitteet.test.ts \
  jotpa/jotpa-hakemuksen-tayttaminen.test.ts \
  "$@" \
  --config=playwright/playwright.config.ts \
  --project=Default \
  --update-snapshots

echo "Done! Linux snapshots updated."
