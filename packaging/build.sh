#!/usr/bin/env bash
# Builds dist/osiris_3.2.0_all.deb, dist/osiris-3.2.0-1.noarch.rpm and dist/OSIRIS-3.2.0.dmg
# Host needs: dpkg-deb, rpmbuild, genisoimage (deb/rpm/dmg-image) and Docker (dmg conversion).
# Usage: ./packaging/build.sh [deb] [rpm] [dmg]     (default: all)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; repo="$(dirname "$here")"
V=3.2.0
out="$here/dist"; mkdir -p "$out"
work="$(mktemp -d)"                       # lives in /tmp; cleaned by the OS
targets=("$@"); [ ${#targets[@]} -gt 0 ] || targets=(deb rpm dmg)

"$here/stage.sh" "$repo" "$work/app"
find "$work/app" -type d -exec chmod 755 {} +; find "$work/app" -type f -exec chmod 644 {} +

build_deb() {
  local r="$work/deb"
  mkdir -p "$r/DEBIAN" "$r/opt" "$r/usr/bin" "$r/lib/systemd/system" "$r/usr/share/applications"
  cp -r "$work/app" "$r/opt/osiris"
  install -m 755 "$here/osiris" "$r/usr/bin/osiris"
  install -m 644 "$here/linux/osiris.service" "$r/lib/systemd/system/"
  install -m 644 "$here/linux/osiris.desktop" "$r/usr/share/applications/"
  cat > "$r/DEBIAN/control" <<CTL
Package: osiris
Version: $V
Section: web
Priority: optional
Architecture: all
Depends: docker.io | docker-ce | moby-engine, curl | wget
Recommends: docker-compose-v2 | docker-compose-plugin
Installed-Size: $(du -sk "$r/opt" | cut -f1)
Maintainer: SSK BLUM <noreply@example.invalid>
Description: O.S.I.R.I.S IT management platform (Docker based)
 Web-based IT management platform: consumables, assets, licences, quotations,
 telecom, work orders, support. Runs as Docker containers managed by the
 "osiris" command and a systemd service. Web UI: http://localhost:8338
CTL
  cat > "$r/DEBIAN/postinst" <<'S'
#!/bin/sh
set -e
/usr/bin/osiris init >/dev/null 2>&1 || true
if [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
  systemctl enable osiris.service >/dev/null 2>&1 || true
fi
echo "O.S.I.R.I.S installed. Start it with:  sudo osiris start   (UI: http://localhost:8338)"
exit 0
S
  cat > "$r/DEBIAN/prerm" <<'S'
#!/bin/sh
set -e
if [ "$1" = remove ] || [ "$1" = purge ]; then
  systemctl disable --now osiris.service >/dev/null 2>&1 || true
fi
exit 0
S
  chmod 755 "$r/DEBIAN/postinst" "$r/DEBIAN/prerm"
  dpkg-deb --root-owner-group --build "$r" "$out/osiris_${V}_all.deb"
}

build_rpm() {
  local s="$work/rpmstage"
  mkdir -p "$s"; cp -r "$work/app" "$s/app"
  install -m 755 "$here/osiris" "$s/osiris"
  cp "$here/linux/osiris.service" "$here/linux/osiris.desktop" "$s/"
  rpmbuild -bb "$here/linux/osiris.spec" --define "stage $s" --define "_topdir $work/rpmtop" \
    --define "_rpmdir $out" --define "_build_name_fmt %%{NAME}-%%{VERSION}-%%{RELEASE}.%%{ARCH}.rpm" \
    --define "_binary_payload w9.gzdio"
}

build_dmg() {
  local d="$work/dmg"
  mkdir -p "$d/OSIRIS.app/Contents/MacOS" "$d/OSIRIS.app/Contents/Resources"
  cp "$here/macos/Info.plist" "$d/OSIRIS.app/Contents/"
  install -m 755 "$here/osiris" "$d/OSIRIS.app/Contents/MacOS/OSIRIS"
  cp -r "$work/app" "$d/OSIRIS.app/Contents/Resources/app"
  ln -s /Applications "$d/Applications"
  cp "$here/macos/README.txt" "$d/README.txt"
  genisoimage -quiet -D -V OSIRIS -no-pad -r -apple -dir-mode 755 -o "$work/osiris.iso" "$d"
  if [ "${OSIRIS_DMG_UDIF:-0}" = 1 ]; then
    # Optional: compress into a true UDIF .dmg using libdmg-hfsplus built in Docker.
    docker build -q -t osiris-dmgtool -f "$here/macos/Dockerfile.dmgtool" "$here/macos" >/dev/null
    docker run --rm -v "$work":/w osiris-dmgtool dmg dmg /w/osiris.iso /w/OSIRIS.dmg
  else
    # Default: hybrid ISO9660/HFS+ disk image with a .dmg name (macOS mounts it by content).
    cp "$work/osiris.iso" "$work/OSIRIS.dmg"
  fi
  cp "$work/OSIRIS.dmg" "$out/OSIRIS-$V.dmg"
}

for t in "${targets[@]}"; do echo "== $t"; "build_$t"; done
ls -lh "$out"
