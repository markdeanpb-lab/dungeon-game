#!/usr/bin/env python3
"""
Kerb Your Enthusiasm - audio build script.

Downloads (optionally) and processes the game's music + sound effects into
  parking/assets/audio/music/*.mp3
  parking/assets/audio/sfx/*.mp3 (+ engine_loop.wav)
  parking/assets/audio/audio.json
  parking/assets/audio/CREDITS.md

Requirements: python3 + numpy, ffmpeg (libmp3lame), curl (only for --download).

Usage:
  python3 tools/make_audio.py --raw /path/to/raw_downloads [--download]

Raw layout expected under --raw:
  music/<incompetech file name>.mp3   (e.g. "Monkeys Spinning Monkeys.mp3")
  sfx/<freesound id>.ogg              (freesound HQ OGG previews)

Processing
  music : trim / fade -> two-pass ffmpeg loudnorm (I=-18 LUFS, TP=-1.5 dBTP, LRA=11,
          linear when possible) -> MP3 128 kbps CBR, stereo, 44.1 kHz
  sfx   : trim / fade / auto-trim silence -> gain so that max momentary loudness
          (400 ms, EBU R128, measured dual-mono = as played) hits a per-sound target
          (main one-shots -10..-13 LUFS momentary, which is about -14..-18 LUFS short-term;
          UI blips / whooshes quieter) -> look-ahead peak limiter at -1.2 dBFS
          -> MP3 112 kbps CBR, mono, 44.1 kHz
  engine loop: crossfaded seamless loop, written as exact-length 16-bit WAV
          (authoritative for looping) plus an MP3 copy.
"""
import argparse, json, os, re, subprocess, sys, tempfile
import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "assets", "audio"))

CC_BY = ("Creative Commons Attribution 4.0 International (CC BY 4.0)",
         "https://creativecommons.org/licenses/by/4.0/")
CC0 = ("Creative Commons 0 1.0 Universal (CC0 1.0) - Public Domain Dedication",
       "https://creativecommons.org/publicdomain/zero/1.0/")

INC_MP3 = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/{}.mp3"
INC_PAGE = "https://incompetech.com/music/royalty-free/index.html?isrc={}"

# ---------------------------------------------------------------- music ----
# start/end in seconds of the source (end=None -> to the end, trailing silence trimmed)
MUSIC = [
    # role, slug, title, incompetech file stem, isrc, start, end, fade_in, fade_out, blurb
    ("round", "monkeys-spinning-monkeys", "Monkeys Spinning Monkeys", "Monkeys Spinning Monkeys",
     "USUAN1400011", 0, None, 0, 2.5,
     "144 bpm cartoon romp: bright flutes + pizzicato strings. The quintessential 'silly chase' cue."),
    ("round", "le-grand-chase", "Le Grand Chase", "Le Grand Chase",
     "USUAN1800021", 0, None, 0, 0,
     "166 bpm slapstick chase - xylophone, tuba, bari sax, trumpet AND real car horns. Made for this game."),
    ("round", "pixel-peeker-polka-faster", "Pixel Peeker Polka - faster", "Pixel Peeker Polka - faster",
     "USUAN1100833", 0, 118, 0, 4,
     "144 bpm 8-bit-flavoured electronic polka - the chiptune-ish round."),
    ("round", "surf-shimmy", "Surf Shimmy", "Surf Shimmy",
     "USUAN1700018", 0, None, 0, 0,
     "170 bpm twangy surf rock (guitar, organ, drums) - instantly danceable."),
    ("round", "upbeat-forever", "Upbeat Forever", "Upbeat Forever",
     "USUAN1500063", 0, 118, 0, 4,
     "164 bpm high-energy ska with skanking guitar and horns."),
    ("round", "happy-happy-game-show", "Happy Happy Game Show", "Happy Happy Game Show",
     "USUAN1600006", 0, 118, 0, 4,
     "230 bpm organ-driven 12-bar boogie with horn stabs - pure game-show energy."),
    ("round", "hyperfun", "Hyperfun", "Hyperfun",
     "USUAN1400038", 0, 118, 0, 4,
     "200 bpm ragtime / saloon piano with tuba and ukulele - frantic and funny."),
    ("round", "scheming-weasel-faster", "Scheming Weasel (faster version)", "Scheming Weasel faster",
     "USUAN1100085", 0, None, 0, 0,
     "168 bpm sneaky cartoon caper - perfect for cars circling and sizing each other up."),
    ("menu", "local-forecast-elevator", "Local Forecast - Elevator", "Local Forecast - Elevator",
     "USUAN1300012", 0, None, 0, 0,
     "82 bpm smooth-jazz 'weather channel' tune deliberately mixed to sound like cheap lift speakers - "
     "ideal 'Kerbside FM' easy-listening for the title screen."),
    ("win", "fanfare-for-space-win", "Fanfare for Space (final climax)", "Fanfare for Space",
     "USUAN1300026", 39.92, None, 0.004, 0,
     "Tongue-in-cheek 'Also sprach Zarathustra' brass+timpani climax (last ~21 s of the piece, "
     "starts on the big hit, natural ending) - comically over-the-top victory."),
]

# lose stinger comes from freesound (CC0 sad trombone), stored with the music
LOSE = dict(slug="sad-trombone", title="wah wah sad trombone", fsid=175409, user="kirbydx",
            preview="175/175409_1326576", start=0.19, end=None, fade_in=0.0, fade_out=0.15,
            blurb="A real trombone 'wah wah wah waaah' (recorded by kirbydx, Zoom H2n).")

# ---------------------------------------------------------------- sfx ------
# key, fsid, user, title, preview path stem, start, end, fade_in, fade_out, target M-max LUFS
SFX = [
    ("record_scratch_1", 431780, "musicvision31", "Record Scratch #5", "431/431780_817038", 0.55, 1.25, 0.003, 0.05, -10),
    ("record_scratch_2", 71853, "ludvique", "record_scratch.wav", "71/71853_1062668", 0, None, 0.003, 0.04, -10),
    ("horn_1", 349922, "DeVern", "Car Horn Honk.wav", "349/349922_2866779", 2.45, 3.2, 0.005, 0.05, -12),
    ("horn_2", 457425, "boedie", "boedie_alfa_romeo_MiTo_honking_car_horn.wav", "457/457425_5613947", 1.12, 1.62, 0.005, 0.08, -12),
    ("horn_3", 388276, "csnmedia", "La cucaracha car Horn.wav", "388/388276_926978", 0, 2.85, 0.005, 0.1, -13),
    ("horn_4", 251611, "inplay", "Clown_Horn.mp3", "251/251611_2459595", 0.05, 0.6, 0.005, 0.12, -12),
    ("tyre_screech_1", 104026, "RutgerMuller", "Tires Squeaking.aif", "104/104026_179538", 0, None, 0.01, 0.2, -13),
    ("tyre_screech_2", 71737, "audible-edge", "Chrysler LHS tire squeal 02 (04-25-2009).wav", "71/71737_995351", 5.75, 6.6, 0.02, 0.25, -13),
    ("crash_1", 346299, "PauliusI", "Car Crash_EXT.wav", "346/346299_3038712", 3.55, 5.2, 0.005, 0.4, -11),
    ("crash_2", 329516, "LPA134", "Hood Impact", "329/329516_424694", 0.05, 1.6, 0.003, 0.5, -12),
    ("crash_3", 321482, "dslrguide", "Metal Hit 2", "321/321482_5485024", 0.05, 1.3, 0.003, 0.3, -12),
    ("park_ding_1", 611113, "5ro4", "bell ding 1.wav", "611/611113_1629501", 0, 1.8, 0.002, 0.4, -12),
    ("park_ding_2", 541985, "Rob_Marion", "GASP_Chimes_Success_4.wav", "541/541985_6856600", 0, 1.4, 0.002, 0.2, -12),
    ("eliminated_1", 497093, "v0idation", "FX swanee whistle down.wav", "497/497093_942821", 0, None, 0.005, 0.06, -12),
    ("eliminated_2", 362206, "TaranP", "horn_fail_wahwah_1.wav", "362/362206_6629901", 0, 3.9, 0.005, 0.4, -12),
    ("click_1", 342200, "Christopherderp", "Videogame Menu BUTTON CLICK", "342/342200_3908740", 0, None, 0.001, 0.02, -18),
    ("click_2", 467951, "benzix2", "UI Button Click", "467/467951_6769414", 0, None, 0.001, 0.02, -18),
    ("countdown_beep", 881249, "ElevatorFan2020", "Race Countdown", "881/881249_14269391", 0, 0.8, 0.002, 0.15, -14),
    ("go_beep", 881249, "ElevatorFan2020", "Race Countdown", "881/881249_14269391", 3.0, 4.8, 0.002, 0.3, -13),
    ("radio_pips", 696048, "Musik-Fan", "Up to the top of the hour Beep", "696/696048_13817463", 0, None, 0.002, 0.02, -15),
    ("crowd_cheer", 752709, "Nox_Sound", "Voice_Crowd_Small_Expression_Applause_Cheer_Stereo", "752/752709_9250976", 0, None, 0.01, 0.3, -14),
    ("whoosh_1", 683101, "florianreichelt", "quick woosh", "683/683101_6253486", 0.03, 0.65, 0.005, 0.1, -16),
    ("whoosh_2", 486234, "BennettFilmTeacher", "Whoosh For Whip Zoom", "486/486234_7254895", 0.82, 1.25, 0.005, 0.08, -16),
    ("boost", 404333, "strexet", "Nitro Activation", "404/404333_7167147", 0, None, 0.005, 0.3, -14),
    ("bin_crash", 377888, "usernamemoe", "Trash can falling over - multiple times - Muelltonne umkippen", "377/377888_873976", 0.3, 1.6, 0.005, 0.3, -12),
    ("warden_whistle", 218318, "SpliceSound", "Referee whistle blow, gymnasium.wav", "218/218318_1480854", 0.03, 1.3, 0.003, 0.4, -13),
]
ENGINE = dict(key="engine_loop", fsid=679693, user="grauxonen", title="T4-19TD-2000-Engine-Loop.wav",
              preview="679/679693_8284914", loop_len=2.0, xfade=0.2, target_I=-22)

FS_PAGE = "https://freesound.org/s/{}/"
FS_PREVIEW = "https://cdn.freesound.org/previews/{}-hq.ogg"


# ---------------------------------------------------------------- helpers --
def sh(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode:
        sys.stderr.write(r.stderr[-3000:])
        raise SystemExit("command failed: " + " ".join(cmd))
    return r


def decode(path, ch):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", str(ch), "-ar", str(SR),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, ch).copy()


def write_f32(x, path):
    x.astype(np.float32).tofile(path)


def f32_input(path, ch):
    return ["-f", "f32le", "-ar", str(SR), "-ac", str(ch), "-i", path]


def cut(x, start, end, fi, fo, trim_tail=True, lead=False):
    a = int(round(start * SR))
    b = len(x) if end is None else min(len(x), int(round(end * SR)))
    y = x[a:b].copy()
    if lead:
        y = trim_lead(y, -50)
    if trim_tail:  # drop trailing near-silence (< -60 dBFS)
        mag = np.abs(y).max(axis=1)
        idx = np.nonzero(mag > 10 ** (-60 / 20))[0]
        if len(idx):
            y = y[: idx[-1] + 1 + int(0.01 * SR)]
    if fi > 0:
        n = min(len(y), int(fi * SR))
        y[:n] *= np.linspace(0, 1, n)[:, None] ** 2
    if fo > 0:
        n = min(len(y), int(fo * SR))
        y[-n:] *= (np.linspace(1, 0, n)[:, None]) ** 2
    return y


def trim_lead(y, rel_db=-45):
    mag = np.abs(y).max(axis=1)
    thr = mag.max() * 10 ** (rel_db / 20)
    i = int(np.argmax(mag > thr))
    i = max(0, i - int(0.004 * SR))
    return y[i:]


def ebur128(path_args, pre=""):
    """Returns (max momentary loudness, integrated loudness, true peak). `pre` = optional filter
    prefix; mono SFX are measured as dual-mono (pan to stereo) = how they sound when played."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-v", "verbose"] + path_args +
                       ["-af", pre + "ebur128=framelog=verbose:peak=true", "-f", "null", "-"],
                       capture_output=True, text=True)
    m = [float(v) for v in re.findall(r"M:\s*(-?[\d.]+)", r.stderr)]
    I = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr)
    tp = re.findall(r"Peak:\s+(-?[\d.inf]+) dBFS", r.stderr)
    return (max(m) if m else -70.0), (float(I[-1]) if I else -70.0), (float(tp[-1]) if tp else 0.0)


DUAL = "pan=stereo|c0=c0|c1=c0,"


def limiter(x, ceil_db=-1.2, look_ms=2.0, rel_ms=60.0):
    c = 10 ** (ceil_db / 20)
    mag = np.abs(x).max(axis=1)
    g = np.minimum(1.0, c / np.maximum(mag, 1e-9))
    w = max(1, int(look_ms / 1000 * SR))
    # sliding minimum over +-w samples (look-ahead and hold)
    pad = np.pad(g, (w, w), constant_values=1.0)
    gm = g.copy()
    for k in range(2 * w + 1):
        gm = np.minimum(gm, pad[k:k + len(g)])
    # smooth release
    a = np.exp(-1.0 / (rel_ms / 1000 * SR))
    out = np.empty_like(gm)
    cur = 1.0
    for i, v in enumerate(gm):
        cur = v if v < cur else a * cur + (1 - a) * v
        out[i] = cur
    y = x * out[:, None]
    return np.clip(y, -c, c)


def ffprobe_dur(path):
    r = sh(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path])
    return float(r.stdout.strip())


# ---------------------------------------------------------------- music ----
def process_music(y, out_mp3, tmpdir, I=-18.0, TP=-1.5, LRA=11.0):
    src = os.path.join(tmpdir, "m.f32")
    write_f32(y, src)

    def pass1(path):
        r = sh(["ffmpeg", "-hide_banner", "-nostats"] + f32_input(path, 2) +
               ["-af", f"loudnorm=I={I}:TP={TP}:LRA={LRA}:print_format=json", "-f", "null", "-"])
        return json.loads(r.stderr[r.stderr.rindex("{"):r.stderr.rindex("}") + 1])

    meas = pass1(src)
    need = I - float(meas["input_i"])
    if float(meas["input_tp"]) + need > TP - 0.3:
        # quiet, peaky source: a purely linear gain would exceed the true-peak ceiling and loudnorm
        # would fall back to dynamic (AGC) mode. Pre-gain + transparent look-ahead limiting instead,
        # so the final loudnorm pass stays linear.
        lim = os.path.join(tmpdir, "m_lim.f32")
        sh(["ffmpeg", "-hide_banner", "-y"] + f32_input(src, 2) +
           ["-af", f"volume={need:.2f}dB,alimiter=limit={10 ** ((TP - 1.0) / 20):.4f}:attack=5:release=80:"
                   "level=false:latency=true", "-f", "f32le", "-ar", str(SR), "-ac", "2", lim])
        src = lim
        meas = pass1(src)
    af = (f"loudnorm=I={I}:TP={TP}:LRA={LRA}:linear=true:"
          f"measured_I={meas['input_i']}:measured_TP={meas['input_tp']}:"
          f"measured_LRA={meas['input_lra']}:measured_thresh={meas['input_thresh']}:"
          f"offset={meas['target_offset']}:print_format=json")
    r = sh(["ffmpeg", "-hide_banner", "-nostats", "-y"] + f32_input(src, 2) +
           ["-af", af, "-ar", str(SR), "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k",
            "-id3v2_version", "3", out_mp3])
    res = json.loads(r.stderr[r.stderr.rindex("{"):r.stderr.rindex("}") + 1])
    return meas, res


# ---------------------------------------------------------------- sfx ------
def process_sfx(y, target, out_mp3, tmpdir, ceil_db=-1.2):
    y = trim_lead(y)
    tmp = os.path.join(tmpdir, "s.f32")
    padded = np.concatenate([y, np.zeros((int(0.45 * SR), 1), np.float32)])
    write_f32(padded, tmp)
    M, _, _ = ebur128(f32_input(tmp, 1), DUAL)
    gain_db = target - M
    peak_db = 20 * np.log10(np.abs(y).max() + 1e-9)
    # allow at most 4 dB of limiting so transients keep their punch
    gain_db = min(gain_db, ceil_db - peak_db + 4.0)
    z = limiter(y * 10 ** (gain_db / 20), ceil_db)
    write_f32(z, tmp)
    sh(["ffmpeg", "-hide_banner", "-y"] + f32_input(tmp, 1) +
       ["-ar", str(SR), "-ac", "1", "-c:a", "libmp3lame", "-b:a", "112k", out_mp3])
    write_f32(np.concatenate([z, np.zeros((int(0.45 * SR), 1), np.float32)]), tmp)
    M2, _, _ = ebur128(f32_input(tmp, 1), DUAL)
    return M, gain_db, M2, 20 * np.log10(np.abs(z).max() + 1e-9)


def make_engine_loop(x, out_wav, out_mp3, tmpdir, loop_len, xfade, target_I):
    """Seamless loop. The loop length P is chosen (near loop_len) where the engine's firing cycle is
    in phase with the start (max normalised cross-correlation), then out[0:C] = head*fadein +
    x[P:P+C]*fadeout - linear (equal-gain) fade for well-correlated material, else equal-power."""
    C = int(round(xfade * SR))
    s0 = x[:, 0].astype(np.float64)
    head = s0[:C]
    lo, hi = int(loop_len * 0.92 * SR), len(s0) - C
    assert hi > lo, "source too short for loop"
    best_r, P = -2, lo
    for p in range(lo, hi):
        b = s0[p:p + C]
        r = np.dot(head, b) / np.sqrt(np.dot(head, head) * np.dot(b, b) + 1e-12)
        if r > best_r:
            best_r, P = r, p
    t = np.linspace(0, 1, C)
    fin, fout = (t, 1 - t) if best_r > 0.8 else (np.sin(t * np.pi / 2), np.cos(t * np.pi / 2))
    out = s0[:P].copy()
    out[:C] = s0[:C] * fin + s0[P:P + C] * fout
    out -= out.mean()
    tmp = os.path.join(tmpdir, "e.f32")
    write_f32(np.tile(out, 4)[:, None], tmp)
    _, I, _ = ebur128(f32_input(tmp, 1), DUAL)
    out *= 10 ** ((target_I - I) / 20)
    pk = np.abs(out).max()
    if pk > 10 ** (-1.5 / 20):
        out *= 10 ** (-1.5 / 20) / pk
    pcm = np.round(np.clip(out, -1, 1) * 32767).astype("<i2")
    import wave
    with wave.open(out_wav, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    # seam check: jump at the loop point vs typical sample-to-sample change
    d = np.abs(np.diff(np.concatenate([out, out[:1]])))
    seam = d[-1] / (np.percentile(d, 99) + 1e-12)
    write_f32(np.tile(out, 1)[:, None], tmp)
    sh(["ffmpeg", "-hide_banner", "-y"] + f32_input(tmp, 1) +
       ["-ar", str(SR), "-ac", "1", "-c:a", "libmp3lame", "-b:a", "112k", out_mp3])
    return P, seam, best_r


# ---------------------------------------------------------------- main -----
def download(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    sh(["curl", "-s", "-f", "-L", "-m", "120", "-o", dest, url])


def attribution(title):
    return (f"\"{title}\" Kevin MacLeod (incompetech.com)\n"
            "Licensed under Creative Commons: By Attribution 4.0 License\n"
            "http://creativecommons.org/licenses/by/4.0/")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True, help="directory with raw downloads (music/, sfx/)")
    ap.add_argument("--download", action="store_true", help="fetch missing raw files")
    args = ap.parse_args()
    rawm = os.path.join(args.raw, "music"); raws = os.path.join(args.raw, "sfx")
    os.makedirs(os.path.join(OUT, "music"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "sfx"), exist_ok=True)

    if args.download:
        for m in MUSIC:
            download(INC_MP3.format(m[3].replace(" ", "%20")), os.path.join(rawm, m[3] + ".mp3"))
        for s in SFX:
            download(FS_PREVIEW.format(s[4]), os.path.join(raws, f"{s[1]}.ogg"))
        download(FS_PREVIEW.format(LOSE["preview"]), os.path.join(raws, f"{LOSE['fsid']}.ogg"))
        download(FS_PREVIEW.format(ENGINE["preview"]), os.path.join(raws, f"{ENGINE['fsid']}.ogg"))

    manifest = {"music": {"round": []}, "sfx": {}, "loops": {}, "credits": []}
    credits = {"music": [], "sfx": []}
    report = []
    with tempfile.TemporaryDirectory() as td:
        # ---- music
        for role, slug, title, stem, isrc, st, en, fi, fo, blurb in MUSIC:
            x = decode(os.path.join(rawm, stem + ".mp3"), 2)
            y = cut(x, st, en, fi, fo, lead=True)  # no dead air at the start of music
            out = os.path.join(OUT, "music", slug + ".mp3")
            meas, res = process_music(y, out, td)
            dur = round(ffprobe_dur(out), 1)
            entry = {"file": f"music/{slug}.mp3", "title": title, "artist": "Kevin MacLeod", "dur": dur}
            if role == "round":
                entry["startMax"] = max(0, int(dur - 40 - max(fo, 2)))
                manifest["music"]["round"].append(entry)
            else:
                manifest["music"][role] = entry
            manifest["credits"].append(attribution(title.split(" (final")[0]).replace("\n", " "))
            credits["music"].append((role, slug, title, stem, isrc, st, en, dur, blurb))
            report.append(f"music {slug:28s} dur={dur:6.1f} in_I={meas['input_i']} out_I={res['output_i']} "
                          f"out_TP={res['output_tp']} type={res['normalization_type']}")
        # lose stinger
        L = LOSE
        x = decode(os.path.join(raws, f"{L['fsid']}.ogg"), 2)
        y = cut(x, L["start"], L["end"], L["fade_in"], L["fade_out"])
        out = os.path.join(OUT, "music", L["slug"] + ".mp3")
        meas, res = process_music(y, out, td, I=-17.0)
        dur = round(ffprobe_dur(out), 1)
        manifest["music"]["lose"] = {"file": f"music/{L['slug']}.mp3", "title": "Sad Trombone",
                                     "artist": L["user"], "dur": dur}
        report.append(f"music {L['slug']:28s} dur={dur:6.1f} in_I={meas['input_i']} out_I={res['output_i']} "
                      f"out_TP={res['output_tp']} type={res['normalization_type']}")

        # ---- sfx
        for key, fsid, user, title, prev, st, en, fi, fo, tgt in SFX:
            x = decode(os.path.join(raws, f"{fsid}.ogg"), 1)
            y = cut(x, st, en, fi, fo)
            out = os.path.join(OUT, "sfx", key + ".mp3")
            M, g, M2, pk = process_sfx(y, tgt, out, td)
            base = re.sub(r"_\d+$", "", key)
            manifest["sfx"].setdefault(base, []).append(f"sfx/{key}.mp3")
            credits["sfx"].append((key, fsid, user, title, st, en))
            report.append(f"sfx   {key:18s} dur={ffprobe_dur(out):5.2f} srcM={M:6.1f} gain={g:+5.1f} "
                          f"outM={M2:6.1f} peak={pk:5.1f}")
        E = ENGINE
        x = decode(os.path.join(raws, f"{E['fsid']}.ogg"), 1)
        wav = os.path.join(OUT, "sfx", "engine_loop.wav"); mp3 = os.path.join(OUT, "sfx", "engine_loop.mp3")
        P, seam, corr = make_engine_loop(x, wav, mp3, td, E["loop_len"], E["xfade"], E["target_I"])
        manifest["sfx"]["engine_loop"] = ["sfx/engine_loop.wav"]
        manifest["loops"]["engine_loop"] = {"wav": "sfx/engine_loop.wav", "mp3": "sfx/engine_loop.mp3",
                                            "samples": P, "sampleRate": SR, "dur": P / SR,
                                            "note": "Use the WAV for seamless looping (exact sample length, "
                                                    "crossfaded seam). The MP3 copy has encoder padding at "
                                                    "both ends and will click/gap if looped. Vary pitch via "
                                                    "playbackRate (~0.8 idle .. 1.6 fast)."}
        credits["sfx"].append(("engine_loop", E["fsid"], E["user"], E["title"], 0, None))
        report.append(f"loop  engine_loop samples={P} ({P/SR:.3f}s) seam_ratio={seam:.2f} xcorr={corr:.3f}")

    manifest["credits"].append("Sound effects: freesound.org contributors (CC0) - see CREDITS.md")
    manifest["notes"] = {
        "music": "Loudness-normalised to -18 LUFS integrated, true peak <= -1.5 dBTP, MP3 128k stereo 44.1k. "
                 "Round tracks start on the music (no intro silence); startMax leaves >= 40 s before the end/fade.",
        "sfx": "MP3 112k mono 44.1k; max momentary loudness (as played) ~ -10..-14 LUFS for main one-shots, "
               "-16..-18 whooshes, UI clicks quieter; sample peak <= -1.2 dBFS. MP3 decoders may add ~25 ms "
               "of encoder delay at the start of each file.",
        "lose": "music.lose is a short sad-trombone stinger (CC0); sfx.eliminated are shorter comedic fails.",
    }
    with open(os.path.join(OUT, "audio.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    write_credits(credits)
    print("\n".join(report))


def write_credits(c):
    L = ["# Audio credits - Kerb Your Enthusiasm", "",
         "All audio is free to use in a freely shared (or commercial) game under the licences below.",
         "Music by Kevin MacLeod is **CC BY 4.0 - attribution is REQUIRED** (show the lines below in the "
         "game's credits screen / about page). Sound effects are **CC0** (no attribution required; credited "
         "here as a courtesy).", "",
         "Files were trimmed, faded, loudness-normalised and re-encoded by `parking/tools/make_audio.py` "
         "(modifications are permitted by both licences).", "",
         "## Music", "",
         "| File | Title | Author | Use | Source | Licence |", "|---|---|---|---|---|---|"]
    for role, slug, title, stem, isrc, st, en, dur, blurb in c["music"]:
        edit = "full track" if (st == 0 and en is None) else f"excerpt {st:g}s-{'end' if en is None else f'{en:g}s'}"
        L.append(f"| `music/{slug}.mp3` | {title} | Kevin MacLeod | {role} ({edit}, {dur}s) | "
                 f"[page]({INC_PAGE.format(isrc)}) / [mp3]({INC_MP3.format(stem.replace(' ', '%20'))}) | "
                 f"[CC BY 4.0]({CC_BY[1]}) |")
    Lo = LOSE
    L.append(f"| `music/{Lo['slug']}.mp3` | {Lo['title']} | {Lo['user']} (freesound) | lose stinger | "
             f"[freesound #{Lo['fsid']}]({FS_PAGE.format(Lo['fsid'])}) | [CC0 1.0]({CC0[1]}) |")
    L += ["", "### Required attribution lines (copy into the in-game credits)", "", "```"]
    for role, slug, title, *_ in c["music"]:
        L.append(attribution(title.split(" (final")[0]))
        L.append("")
    L += ["```", "", "Combined form (also accepted by incompetech.com):", "", "```"]
    titles = []
    for m in c["music"]:
        t = m[2].split(" (final")[0]
        if t not in titles:
            titles.append(t)
    L.append(", ".join(f'"{t}"' for t in titles))
    L += ["Kevin MacLeod (incompetech.com)", "Licensed under Creative Commons: By Attribution 4.0",
          "http://creativecommons.org/licenses/by/4.0/", "```", "",
          "## Sound effects (all CC0 1.0, from freesound.org)", "",
          f"Licence: {CC0[0]} - {CC0[1]}", "",
          "| File | Original title | Author | Source | Excerpt |", "|---|---|---|---|---|"]
    for key, fsid, user, title, st, en in c["sfx"]:
        ext = "wav + mp3" if key == "engine_loop" else "mp3"
        exc = "loop built from start" if key == "engine_loop" else (
            "whole" if (st == 0 and en is None) else f"{st:g}s-{'end' if en is None else f'{en:g}s'}")
        L.append(f"| `sfx/{key}.{ext.split(' ')[0]}`{' (+ .mp3)' if key=='engine_loop' else ''} | {title} | "
                 f"{user} | [freesound #{fsid}]({FS_PAGE.format(fsid)}) | {exc} |")
    L += ["", "Courtesy credit line (optional, CC0): Sound effects from freesound.org by musicvision31, ludvique, "
          "DeVern, boedie, csnmedia, inplay, RutgerMuller, audible-edge, PauliusI, LPA134, dslrguide, 5ro4, "
          "Rob_Marion, v0idation, TaranP, Christopherderp, benzix2, ElevatorFan2020, Musik-Fan, Nox_Sound, "
          "florianreichelt, BennettFilmTeacher, strexet, usernamemoe, SpliceSound, grauxonen, kirbydx.", ""]
    with open(os.path.join(OUT, "CREDITS.md"), "w") as f:
        f.write("\n".join(L))


if __name__ == "__main__":
    main()
