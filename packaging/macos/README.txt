O.S.I.R.I.S for macOS
=====================
Requires Docker Desktop (https://www.docker.com/products/docker-desktop/).

1. Drag OSIRIS.app to Applications.
2. First launch: right-click OSIRIS.app -> Open -> Open (the app is not code-signed).
   If macOS still refuses:  xattr -dr com.apple.quarantine /Applications/OSIRIS.app
3. OSIRIS starts Docker Desktop if needed, builds the containers (a few minutes the first
   time, internet required) and opens http://localhost:8338.

Data, settings (.env) and backups: ~/Library/Application Support/OSIRIS
Log of the last launches:          ~/Library/Application Support/OSIRIS/osiris.log

Terminal control:  /Applications/OSIRIS.app/Contents/MacOS/OSIRIS help
