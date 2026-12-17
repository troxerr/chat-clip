#!/bin/zsh
# Package the approved purple profile artwork at each application's icon size.
set -euo pipefail
cd "$(dirname "$0")/.."
source_icon=growth/clipspike-purple.png
sips -z 1024 1024 "$source_icon" --out mac/icon.png >/dev/null
sips -z 512 512 "$source_icon" --out mac/icon-512.png >/dev/null
sips -z 192 192 "$source_icon" --out site/icon.png >/dev/null
cp site/icon.png web/public/icon.png
cp mac/icon.png Icon/AppIcon.icon/Assets/clipspike.png
