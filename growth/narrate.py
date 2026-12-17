"""Local male narration. Run with the isolated runtime installed by setup-narrator.sh."""
import json
import re
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import parselmouth
import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = Path(__file__).resolve().parent / 'data/narrator'
VOICE = 'am_michael'
SPEED = 0.94
RATE = 24000


def spoken(line):
    line = re.sub(r'\bClipSpike\b', 'Clip Spike', line, flags=re.I)
    line = re.sub(r'\bVOD\b', 'vod', line)
    return re.sub(r'\b(twenty|thirty|forty|fifty) (one|two|three|four|five|six|seven|eight|nine)\b', r'\1-\2', line)


def synthesize(lines):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 3
    opts.inter_op_num_threads = 1
    ort.disable_telemetry_events()
    session = ort.InferenceSession(str(ROOT/'kokoro-v1.0.onnx'), opts, providers=['CPUExecutionProvider'])
    model = Kokoro.from_session(session, str(ROOT/'voices-v1.0.bin'))
    clips, medians = [], []
    for line in lines:
        clip, rate = model.create(spoken(line), voice=VOICE, speed=SPEED, lang='en-us')
        if rate != RATE or len(clip) < RATE * .45 or not np.isfinite(clip).all():
            raise ValueError('Invalid synthesized speech')
        pitch = parselmouth.Sound(clip, sampling_frequency=rate).to_pitch(
            pitch_floor=65, pitch_ceiling=290).selected_array['frequency']
        voiced = pitch[pitch > 0]
        if not voiced.size:
            raise ValueError('No voiced audio')
        medians.append(round(float(np.median(voiced)), 1))
        # Keep the model's natural inflection. Only smooth the edges and balance loudness.
        ramp = np.linspace(0, 1, 120)
        clip[:120] *= ramp
        clip[-120:] *= ramp[::-1]
        gain = min(.90 / np.max(np.abs(clip)), .115 / np.sqrt(np.mean(clip**2)))
        clips.append(clip * gain)
    # Spread any extra reading time across cuts instead of stopping after short hooks.
    lead = round(.18 * RATE)
    tail = round(.48 * RATE)
    gap = max(round(.29 * RATE), (15 * RATE - lead - tail - sum(map(len, clips)) + 3) // 4)
    chunks = [np.zeros(lead)]
    bounds = []
    pos = lead
    for i, clip in enumerate(clips):
        bounds.append([pos / RATE, (pos + len(clip)) / RATE, lines[i]])
        chunks.extend([clip, np.zeros(gap)])
        pos += len(clip) + gap
    chunks.append(np.zeros(tail))
    sf.write('narration.wav', np.concatenate(chunks), RATE)
    print(json.dumps(dict(segments=bounds, voice=VOICE, speed=SPEED, medianHz=medians)))


if __name__ == '__main__':
    synthesize(json.load(sys.stdin))
