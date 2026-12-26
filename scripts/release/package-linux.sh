#!/usr/bin/env bash
# Runs inside the disposable Debian build container. Tauri has created a .deb
# and a PKGBUILD referencing its own release tarball. Do not rebuild the app.
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
bundle=$PWD/target/release/bundle
out=$PWD/installers
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

deb="$out/Oncology-Assistant_${version}_amd64.deb"
pac="$out/oncology-assistant-bin-$version-1-x86_64.pkg.tar.zst"
image="$out/Oncology-Assistant-$version-x86_64.AppImage"
install -m644 "$bundle/deb/Oncology Assistant_${version}_amd64.deb" "$deb"
test "$(dpkg-deb -f "$deb" Version)" = "$version"
test "$(dpkg-deb -f "$deb" Architecture)" = amd64
dpkg-deb -x "$deb" "$work/install"
ldd "$work/install/usr/bin/oncology-assistant" > "$work/ldd.txt"
if grep 'not found' "$work/ldd.txt"; then exit 1; fi

# Debian's makepkg has different defaults and cannot resolve Arch dependencies.
# Only the packaging step runs here. Keep the generated PKGBUILD's dependencies.
# Initialize the empty database in this container before makepkg queries it
# as an unprivileged user for .BUILDINFO.
mkdir -p /var/lib/pacman
pacman -Dk
mkdir "$work/arch"
cp "$bundle/pacman/PKGBUILD" "$bundle/pacman/"*.tar.gz "$work/arch/"
cp /etc/makepkg.conf "$work/arch/makepkg.conf"
cat >> "$work/arch/makepkg.conf" <<'EOF'
CARCH=x86_64
PKGEXT='.pkg.tar.zst'
COMPRESSZST=(zstd -c -T2 -10 -)
EOF
chmod 711 "$work"
chown -R node:node "$work/arch"
(
  cd "$work/arch"
  runuser -u node -- makepkg --config "$PWD/makepkg.conf" --nodeps --noconfirm
)
install -m644 "$work/arch/$(basename "$pac")" "$pac"
[[ $(pacman -Qp "$pac") == "oncology-assistant-bin $version-1" ]]
bsdtar -xOf "$pac" .PKGINFO > "$work/PKGINFO"
grep -Fxq 'arch = x86_64' "$work/PKGINFO"
for dep in dbus libsecret ca-certificates xdg-utils webkit2gtk-4.1 gtk3; do
  grep -Fxq "depend = $dep" "$work/PKGINFO"
done

(
  cd "$work"
  curl -fLSs --retry 4 --max-time 180 -o appimagetool \
    https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage
  curl -fLSs --retry 4 --max-time 180 -o runtime \
    https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
  sha256sum --check <<'EOF'
ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0  appimagetool
2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d  runtime
EOF
  chmod +x appimagetool
  ./appimagetool --appimage-extract >/dev/null
)
scripts/package-linux-appimage.sh "$work/install" "$work/squashfs-root/AppRun" "$work/runtime" "$image"
scripts/verify-linux-preview.sh "$deb" "$pac" "$image"
