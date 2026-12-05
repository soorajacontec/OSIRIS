#!/bin/bash
# Adds a 2GB swap file — recommended on a 1GB RAM AWS instance so brief
# memory spikes (npm install, pg_dump, traffic bursts) get swapped
# instead of triggering the OOM killer. Run once on the host (not in Docker).
set -e

SWAP_FILE=/swapfile
SWAP_SIZE=2G

if swapon --show | grep -q "$SWAP_FILE"; then
  echo "Swap already active at $SWAP_FILE — nothing to do."
  exit 0
fi

echo "Creating ${SWAP_SIZE} swap file at ${SWAP_FILE}..."
sudo fallocate -l $SWAP_SIZE $SWAP_FILE || sudo dd if=/dev/zero of=$SWAP_FILE bs=1M count=2048
sudo chmod 600 $SWAP_FILE
sudo mkswap $SWAP_FILE
sudo swapon $SWAP_FILE

if ! grep -q "$SWAP_FILE" /etc/fstab; then
  echo "$SWAP_FILE none swap sw 0 0" | sudo tee -a /etc/fstab
fi

# Favor RAM over swap (swap is a safety net, not primary memory) — lower
# swappiness reduces unnecessary swapping of active Postgres/Node pages.
sudo sysctl vm.swappiness=10
if ! grep -q "vm.swappiness" /etc/sysctl.conf; then
  echo "vm.swappiness=10" | sudo tee -a /etc/sysctl.conf
fi

echo "Done."
free -h
