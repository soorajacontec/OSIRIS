#!/usr/bin/env bash
# Builds windows/dist/OSIRIS.exe (Windows x64). Requires only Docker.
# Staging happens inside the throwaway Go container, so nothing is left in the repo.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"
mkdir -p "$here/dist"
docker run --rm \
  -v "$root":/repo:ro -v "$here/dist":/out \
  -e GOOS=windows -e GOARCH=amd64 -e CGO_ENABLED=0 -e GOFLAGS=-buildvcs=false \
  golang:1.22-alpine sh -ec '
    cp -r /repo/windows/launcher /build && cd /build && mkdir payload
    cp /repo/Dockerfile /repo/package.json /repo/package-lock.json /repo/server.js /repo/schema.sql payload/
    cp -r /repo/public payload/public
    cp /repo/windows/docker-compose.yml /repo/windows/Dockerfile.db payload/
    go vet ./... && go build -trimpath -ldflags "-s -w" -o /out/OSIRIS.exe .'
ls -lh "$here/dist/OSIRIS.exe"
