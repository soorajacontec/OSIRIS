#!/bin/sh
# usage: stage.sh <repo-root> <dest>   -> application payload (build context + compose)
set -eu
repo=$1; dest=$2
mkdir -p "$dest"
cp "$repo/Dockerfile" "$repo/package.json" "$repo/package-lock.json" "$repo/server.js" "$repo/schema.sql" "$dest/"
cp -r "$repo/public" "$dest/public"
cp "$repo/windows/Dockerfile.db" "$dest/"
sed 's#- \./backups:/backups#- ${OSIRIS_BACKUPS:?set OSIRIS_BACKUPS}:/backups:z#' "$repo/windows/docker-compose.yml" > "$dest/docker-compose.yml"
grep -q 'OSIRIS_BACKUPS' "$dest/docker-compose.yml"
