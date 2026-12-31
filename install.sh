#!/bin/sh
# Copies the applet into your own extensions folder. No root needed.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/g1a-power-meter@local"
mkdir -p "$dest"
cp "$here/metadata.json" "$here/extension.js" "$here/metrics.js" "$here/stylesheet.css" "$dest/"
echo "Installed. Log out and back in, then run: gnome-extensions enable g1a-power-meter@local"
