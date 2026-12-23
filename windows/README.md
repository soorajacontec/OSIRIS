# O.S.I.R.I.S for Windows

`dist/OSIRIS.exe` is a single self-contained launcher (Windows 10/11 x64). It embeds the app, so
nothing else needs to be copied. Requirement: **Docker Desktop** (WSL 2 backend).

**One-step install:** `powershell -ExecutionPolicy Bypass -File .\install.ps1` (installs Docker Desktop via winget
if missing, copies the exe, starts everything). Options: `-Lan`, `-Url <link>`, `-ExePath <file>`, `-SkipDocker`.

Or just double-click `OSIRIS.exe`. It unpacks to `%LOCALAPPDATA%\OSIRIS`, starts Docker Desktop if needed, builds
and starts the containers, and opens http://localhost:8338. The first run creates `.env` with random
secrets and a desktop shortcut.

Run `OSIRIS.exe help` for the other commands: `stop`, `status`, `logs`, `backup`, `lan on|off`,
`folder`, `uninstall [--purge]`.

Containers use `restart: unless-stopped`, so the app returns whenever Docker Desktop starts
(enable *Start Docker Desktop when you sign in*).

Rebuild the exe (needs only Docker, run on Linux/macOS/WSL): `./windows/build.sh`.
Config lives in `docker-compose.yml` and `Dockerfile.db` here; the root `docker-compose.yml` is the Linux/AWS profile.
