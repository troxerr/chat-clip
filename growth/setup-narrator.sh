#!/bin/bash
# Install the local voice runtime separately from the video renderer.
set -euo pipefail
cd "$(dirname "$0")"
dir=data/narrator
if [[ ! -x "$dir/bin/python" ]]; then uv venv --python 3.12 "$dir"; fi
uv pip install --python "$dir/bin/python" kokoro-onnx==0.4.9 praat-parselmouth==0.4.7 soundfile==0.14.0 numpy==2.5.5 onnxruntime==1.32.0
cd "$dir"
get_asset() {
  local name="$1" digest="$2"
  if [[ -f "$name" ]] && echo "$digest  $name" | shasum -a 256 -c - >/dev/null; then return; fi
  curl -fsSL --retry 2 "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$name" -o "$name.part"
  echo "$digest  $name.part" | shasum -a 256 -c -
  mv "$name.part" "$name"
}
get_asset kokoro-v1.0.onnx 7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5
get_asset voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
