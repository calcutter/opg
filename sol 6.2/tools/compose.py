"""Render the original Alder Pass score and web icon into their asset folders."""
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
RATE = 32_000
BAR = 4
LENGTH = 12 * BAR
TAU = np.pi * 2

CHORDS = [
    (38, 45, 48, 53), (38, 45, 52, 57), (34, 41, 45, 50), (36, 43, 47, 52),
    (38, 45, 48, 53), (38, 43, 48, 55), (34, 41, 45, 53), (33, 40, 43, 52),
    (38, 45, 48, 57), (41, 48, 52, 57), (34, 41, 45, 50), (33, 40, 47, 52),
]
MELODY = [
    (1, 1.25, 65), (2, .75, 64), (3, 2.5, 60), (4, 1, 62), (4, 3, 57),
    (5, 1.75, 62), (6, .5, 65), (7, 2.5, 64), (8, 1, 69), (9, 0, 67),
    (9, 2.5, 64), (10, 1.5, 62), (11, .75, 57), (11, 2, 52),
]


def compose():
    mix = np.zeros((LENGTH * RATE, 2), dtype=np.float64)

    def place(seconds, signal, amplitude, pan):
        index = (int(seconds * RATE) + np.arange(len(signal))) % len(mix)
        mix[index, 0] += signal * amplitude * np.sqrt(1 - pan)
        mix[index, 1] += signal * amplitude * np.sqrt(pan)

    for bar, chord in enumerate(CHORDS):
        for voice, note in enumerate(chord):
            t = np.arange(int(5.45 * RATE)) / RATE
            hz = 440 * 2 ** ((note - 69) / 12)
            phase = TAU * hz * t
            signal = .56 * np.sin(phase) + .20 * np.sin(phase * 1.002) + .10 * np.sin(phase * 2.0)
            signal += .047 * np.sin(phase * 3 + .57 * np.sin(TAU * .29 * t))
            signal *= np.minimum(1, t / 1.2) ** 1.8 * np.minimum(1, (5.45 - t) / 1.6) ** 1.7
            signal *= .92 + .08 * np.sin(TAU * (.12 + voice * .024) * t + bar)
            place(bar * BAR + voice * .105, signal, .102 if voice == 0 else .053, .27 + voice * .15)
        for offset, pitch, power in [(0, 43, .053), (2.75, 39, .026)]:
            t = np.arange(RATE * 2) / RATE
            throb = np.sin(TAU * (pitch * t + 3 * (1 - np.exp(-8 * t))))
            throb *= np.minimum(1, t * 65) * np.exp(-t * 5.4)
            place(bar * BAR + offset, throb, power, .5)

    for bar, offset, note in MELODY:
        t = np.arange(4 * RATE) / RATE
        phase = TAU * 440 * 2 ** ((note - 69) / 12) * t
        bell = np.sin(phase) * np.exp(-t * 1.45)
        bell += .26 * np.sin(phase * 2.02 + .5) * np.exp(-t * 2.85)
        bell += .11 * np.sin(phase * 3.012) * np.exp(-t * 6.2)
        bell *= np.minimum(t * 130, 1) * np.minimum((4 - t) * 5, 1)
        when = BAR * bar + offset
        for delay, volume, pan in [(0, .095, .53), (.29, .029, .23), (.57, .019, .79), (.88, .010, .42)]:
            place(when + delay, bell, volume, pan)

    rng = np.random.default_rng(872)
    white = rng.standard_normal(len(mix))
    wind = np.convolve(white, np.hanning(88) / 22, mode='same')
    t = np.arange(len(mix)) / RATE
    wind *= .014 * (.65 + .24 * np.sin(TAU * t / 8) + .11 * np.sin(TAU * t / 12))
    mix[:, 0] += wind
    mix[:, 1] += np.roll(wind, 1030)
    pcm = (np.tanh(mix * 2.5) * 28_000).astype("<i2")
    subprocess.run([
        'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(RATE),
        '-ac', '2', '-i', 'pipe:0', '-q:a', '5', '-metadata', 'title=Alder Pass',
        str(ROOT / 'src' / 'assets' / 'alder-pass.mp3'),
    ], input=pcm.tobytes(), check=True)


def icon():
    image = Image.new('RGB', (512, 512), '#101c24')
    draw = ImageDraw.Draw(image)
    for cx, cy, radius, color in [(328,160,69,'#253b40'),(328,160,54,'#3e5350'),(328,160,39,'#e3b279')]:
        draw.ellipse((cx-radius,cy-radius,cx+radius,cy+radius), color)
    draw.polygon([(0,329),(152,114),(258,241),(322,213),(512,343),(512,512),(0,512)], fill='#354c54')
    draw.polygon([(79,216),(152,114),(221,197),(176,173),(155,204),(143,162)], fill='#8c9b93')
    draw.polygon([(0,359),(160,248),(276,326),(389,276),(512,339),(512,512),(0,512)], fill='#182d34')
    for x,y,h in [(55,460,126),(111,447,83),(199,478,149),(378,477,107),(463,459,165)]:
        draw.polygon([(x,y-h),(x-h//4,y-h//3),(x-h//8,y-h//3),(x-h//3,y-4),(x+h//3,y-4),(x+h//8,y-h//3),(x+h//4,y-h//3)], fill='#09191e')
    draw.polygon([(265,384),(323,337),(377,384)], fill='#82918a')
    draw.rectangle((274,384,365,437), fill='#253230')
    draw.rectangle((313,398,332,420), fill='#eab778')
    image.save(ROOT / 'public' / 'icon.png')


if __name__ == '__main__':
    compose()
    icon()
