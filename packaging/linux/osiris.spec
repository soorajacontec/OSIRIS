Name:       osiris
Version:    3.2.0
Release:    1
Summary:    O.S.I.R.I.S IT management platform (Docker based)
License:    Proprietary
BuildArch:  noarch
Requires:   (docker or docker-ce or moby-engine)
Requires:   (curl or wget)
Recommends: (docker-compose-plugin or docker-compose)
Requires(post): systemd
%description
Web-based IT management platform (consumables, assets, licences, quotations, telecom,
work orders, support). Runs as Docker containers managed by the osiris command and a
systemd service. Web UI: http://localhost:8338

%install
mkdir -p %{buildroot}/opt/osiris %{buildroot}/usr/bin %{buildroot}/usr/lib/systemd/system %{buildroot}/usr/share/applications
cp -r %{stage}/app/. %{buildroot}/opt/osiris/
install -m 755 %{stage}/osiris %{buildroot}/usr/bin/osiris
install -m 644 %{stage}/osiris.service %{buildroot}/usr/lib/systemd/system/osiris.service
install -m 644 %{stage}/osiris.desktop %{buildroot}/usr/share/applications/osiris.desktop

%files
/opt/osiris
/usr/bin/osiris
/usr/lib/systemd/system/osiris.service
/usr/share/applications/osiris.desktop

%post
/usr/bin/osiris init >/dev/null 2>&1 || :
systemctl daemon-reload >/dev/null 2>&1 || :
systemctl enable osiris.service >/dev/null 2>&1 || :
echo "O.S.I.R.I.S installed. Start it with:  sudo osiris start   (UI: http://localhost:8338)"

%preun
if [ $1 -eq 0 ]; then
  systemctl disable --now osiris.service >/dev/null 2>&1 || :
fi
%postun
systemctl daemon-reload >/dev/null 2>&1 || :
