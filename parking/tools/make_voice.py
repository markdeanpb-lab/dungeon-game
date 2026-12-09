#!/usr/bin/env python3
"""
make_voice.py -- generate the "DJ Double Yellow" announcer clips for
Kerb Your Enthusiasm (Kerbside FM, 97.4).

TTS model : Kokoro-82M (Apache-2.0, hexgrad) -- https://huggingface.co/hexgrad/Kokoro-82M
Main voice: bm_george (British male)  -- DJ Double Yellow
Side voice: bf_emma   (British female) -- "Traffic Tracy" (a few chatter lines)

Setup (keep the venv / model cache OUTSIDE the repo):
    python3.12 -m venv /tmp/voicevenv && . /tmp/voicevenv/bin/activate
    pip install torch --index-url https://download.pytorch.org/whl/cpu
    pip install kokoro soundfile faster-whisper
    pip install https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
    apt-get install -y espeak-ng ffmpeg
    (Python 3.13 currently fails to build spaCy's deps from source; use 3.12.)

Usage:
    python make_voice.py                    # generate every clip + voice.json
    python make_voice.py --only bump,win    # regenerate some keys (manifest rebuilt from all files)
    python make_voice.py --verify           # also transcribe every clip with Whisper and flag mismatches
    python make_voice.py --manifest-only    # just rebuild voice.json from the existing mp3s

Each line has:
    text  -- subtitle / human-readable text (normal spelling, e.g. "St Albans")
    tts   -- what is actually fed to Kokoro (respellings, "Saint Albans", numbers as words...)
             Kokoro supports inline phoneme overrides: [word](/IPA/)
Processing per clip: trim silence (50 ms pad) -> high-pass 80 Hz -> gentle compression ->
small presence lift -> two-pass loudness normalisation (-16 LUFS, true-peak <= -1.5 dBTP) -> MP3 mono 44.1 kHz CBR.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from difflib import SequenceMatcher

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(HERE, '..', 'assets', 'audio', 'voice'))

MAIN_VOICE = 'bm_george'
MAIN_SPEED = 1.12
SIDE_VOICE = 'bf_emma'
SIDE_SPEED = 1.1
SIDE_NAME = 'Traffic Tracy'

SR_TTS = 24000
SR_OUT = 44100
MP3_BITRATE = '80k'
TARGET_LUFS = -16.0
TARGET_TP = -1.5
PAD_S = 0.05


def L(text, tts=None, speed=None, tracy=False):
    """One line. text = subtitle; tts = text sent to Kokoro (defaults to text with St Albans fixed)."""
    if tts is None:
        tts = text
    tts = tts.replace('St Albans', 'Saint Albans')
    return {
        'text': text,
        'tts': tts,
        'voice': SIDE_VOICE if tracy else MAIN_VOICE,
        'speed': speed or (SIDE_SPEED if tracy else MAIN_SPEED),
        'speaker': SIDE_NAME if tracy else None,
    }


# ---------------------------------------------------------------------------
# THE SCRIPT
# ---------------------------------------------------------------------------
LINES = {
    'ident': [
        L("You're listening to Kerbside FM, 97.4! The only station in St Albans with nowhere to park! "
          "I'm DJ Double Yellow, and I'm stopping for NO ONE!",
          "You're listening to Kerbside F M, ninety-seven point four! The only station in St Albans with nowhere to park! "
          "I'm D J Double Yellow, and I'm stopping for NO ONE!"),
        L("Kerbside FM, 97.4! Broadcasting live from a loading bay on Catherine Street... until the warden turns up.",
          "Kerbside F M, ninety-seven point four! Broadcasting live from a loading bay on Catherine Street... until the warden turns up."),
        L("This is DJ Double Yellow on Kerbside FM! 97.4 on your dial... and zero point zero spaces on your street!",
          "This is D J Double Yellow on Kerbside F M! Ninety-seven point four on your dial... and zero point zero spaces on your street!"),
        L("Kerbside FM! Music to circle the block to. Again... and again... and again!",
          "Kerbside F M! Music to circle the block to. Again... and again... and again!"),
    ],
    'intro': [
        L("Right then, St Albans, here's how it works! While the music's playing, you keep driving. "
          "No stopping, no sneaky parking, no pulling over for a natter! The second the music stops... "
          "grab a space! Any space! But there's always one space fewer than cars. No space? You're out! "
          "Last car standing wins. Simple!"),
        L("Welcome to Kerb Your Enthusiasm! It's musical chairs... with parking spaces! Keep circling while "
          "the tunes are on, and don't you dare park early. When the music cuts out, nab a space, quick as you can! "
          "There's one space fewer every round, and whoever's left without one... is out! Good luck!"),
    ],
    'round_start': [
        L("Fewer spaces, bigger egos! Here we go!"),
        L("New round, St Albans! Engines on, manners off!"),
        L("Another space has vanished! Probably a skip. Off you go!"),
        L("Round and round the Cathedral we go! Keep it moving!"),
        L("Tunes on, foot down... well, twenty miles an hour, obviously. Let's go!"),
        L("Somebody's just bought a second SUV. That's another space gone! Drive!",
          "Somebody's just bought a second S U V. That's another space gone! Drive!"),
        L("Here we go again! Keep circling, and look like you know where you're going!"),
    ],
    'final_round': [
        L("This is it! Two cars. One space. One dream. It's the final round!"),
        L("Final round! Two cars, one space, and absolutely no sharing. May the best parker win!"),
        L("It's the final! Two cars, one space... and a whole street of curtains twitching!"),
    ],
    'music_stop': [
        L("Everybody, PARK IT!", "Everybody, park it!", speed=1.15),
        L("Music's off! Find a space!", speed=1.2),
        L("STOP! Grab a space!", "Stop! Grab a space!", speed=1.2),
        L("Go, go, go! Park!", speed=1.2),
        L("Spaces! NOW!", "Spaces! Now!", speed=1.15),
        L("Quick! Bag yourself a space!", speed=1.2),
        L("Silence! Park up!", speed=1.2),
        L("Scramble!", speed=1.15),
        L("Stop and park it!", speed=1.15),
        L("Find a gap! Any gap!", speed=1.2),
    ],
    'player_parked': [
        L("Lovely parking! Textbook!"),
        L("You're in! And only a fifteen-point turn!"),
        L("Parked! Your nan would be proud."),
        L("Get in! Safe for another round!"),
        L("Tucked in tighter than a sardine! Lovely!"),
        L("Parked! Not even touching the kerb. Mostly."),
    ],
    'player_out': [
        L("No space for you! Off to the Park and Ride with you!"),
        L("Ooh, unlucky! Looks like you're parking in Harpenden!"),
        L("You're out! Back to circling the ring road forever!"),
        L("No space? No chance! Enjoy the bus!"),
        L("Out you go! Try the multi-storey... oh, it's full too."),
        L("That's you done! Leave the car and get the train to London like everyone else!"),
    ],
    'rival_out': [
        L("One down! Off to the Park and Ride with them!"),
        L("Ha! Someone's left circling Dalton Street for all eternity!"),
        L("And they're out! Too busy checking their hair in the mirror."),
        L("Bye bye! That's one less four-by-four on the road!"),
        L("They're out! Didn't even indicate. Shameful."),
        L("Gone! Last seen double-parked outside the posh supermarket."),
        L("Out! Probably blocked in by their own second car."),
    ],
    'cheat': [
        L("Oi! The music's still on! No parking yet!"),
        L("Naughty! You can't park while the tunes are playing! Keep moving!"),
        L("Cheeky! Nobody stops till the music stops!"),
    ],
    'bump': [
        L("Ooh, there goes the no-claims bonus!"),
        L("Crunch! That'll buff out... probably."),
        L("Mind the wing mirror!"),
        L("Oof! That's a strongly worded note on the windscreen."),
        L("Bonk! Insurance job!"),
        L("Steady! It's a street, not a dodgem track!"),
        L("Ouch! Someone fetch that bumper!"),
    ],
    'win': [
        L("WINNER! You are the King of the Kerb! The Monarch of the Mews! St Albans salutes you!",
          "Winner! You are the King of the Kerb! The Monarch of the Mews! St Albans salutes you!"),
        L("You did it! Last car parked! That space is yours. Forever. Well... till Thursday."),
        L("Champion! The parking gods have smiled on you! Take a bow... but don't get out, someone'll nick your space!"),
    ],
    'game_over': [
        L("Oh, hard luck! But don't let it kerb your enthusiasm! Have another go!"),
        L("Game over! Shake it off, warm up the engine, and have another spin round the block!"),
    ],
    'chatter': [
        L("Traffic news with Traffic Tracy! Catherine Street is gridlocked... as usual. Back to you, Double Yellow!",
          tracy=True),
        L("News just in! A residents' parking permit on Bernard Street has sold for more than a three-bed semi. "
          "Estate agents are thrilled."),
        L("Bin day on Dalton Street! Expect delays, wheelie bins in every space, and one very confused fox.",
          tracy=True),
        L("This hour is brought to you by Kev's Kerb Cleaning! We can't find you a space, "
          "but we'll make the kerb look lovely while you look!"),
        L("Reports of an actual free parking space on Grange Street! Experts say it's probably a mirage. Do not approach!"),
        L("Delays on Church Street, where a four-by-four is attempting a twenty-seven point turn. We'll keep you posted.",
          tracy=True),
        L("Fun fact! The Romans built Verulamium with lovely straight roads. Shame they forgot the parking."),
        L("Commuter corner! The 7:42 to London is absolutely packed... but at least the train found somewhere to park.",
          "Commuter corner! The seven forty-two to London is absolutely packed... but at least the train found somewhere to park."),
        L("Feeling stressed? Try my breathing technique. Breathe in... breathe out... and floor it when you see a gap!"),
        L("Kerbside FM is sponsored by Hoot and Toot Driving School! We'll have you parallel parking in under an hour... "
          "or a week... definitely a month.",
          "Kerbside F M is sponsored by Hoot and Toot Driving School! We'll have you parallel parking in under an hour... "
          "or a week... definitely a month."),
        L("Breaking news! A traffic warden has been spotted smiling on Catherine Street. Experts are baffled.",
          tracy=True),
        L("The weather now! Sunny spells, light showers, and a ninety percent chance of someone blocking your drive."),
    ],
    'hazard_bin': [
        L("Uh oh! Somebody's left a wheelie bin in a space! Classic bin day!"),
        L("Bin alert! A wheelie bin has nicked a parking spot! Cheeky bin!"),
    ],
    'hazard_van': [
        L("Delivery van double-parked! Hazards on, driver nowhere to be seen!"),
        L("Watch out! A delivery van's blocking the road. Just five minutes, they said..."),
    ],
    'hazard_warden': [
        L("Traffic warden on the prowl! Don't hang about!"),
        L("Look sharp! There's a warden about, notebook at the ready! Keep it moving!"),
    ],
    # Countdown: one combined clip, plus separate clips for timer-synced use.
    'countdown': [
        L("Three... two... one... DRIVE!", "Three... two... one... Drive!", speed=1.0),
    ],
    'count_3': [L("Three!", speed=1.0)],
    'count_2': [L("Two!", speed=1.0)],
    'count_1': [L("One!", speed=1.0)],
    'count_go': [L("DRIVE!", "Drive!", speed=1.05)],
    'menu': [
        L("Kerb Your Enthusiasm! Tap to play!"),
        L("Kerbside FM presents... Kerb Your Enthusiasm! Tap to play!",
          "Kerbside F M presents... Kerb Your Enthusiasm! Tap to play!"),
    ],

    # ---- v2: items, style parks, pacing, meta -------------------------------------------------
    # Item lines are said whoever used the item (player or rival), so keep them neutral.
    'item_espresso': [
        L("Double espresso! Six quid on St Peter's Street! Worth it!"),
        L("Caffeine! They're driving like they've missed the 7:42!",
          "Caffeine! They're driving like they've missed the seven forty-two!"),
        L("Espresso! Pupils like dinner plates! Off they go!"),
    ],
    'item_clamp': [
        L("Clamped! That's a hundred and twenty quid, payable to the council!"),
        L("Wheel clamp! About as mobile as London Road at rush hour!"),
        L("Clamped! Music to the council's ears!"),
    ],
    'item_alarm': [
        L("Car alarm! Every curtain on the street just twitched!"),
        L("Ooh, a car alarm! That's woken the Romans up in Verulamium!"),
        L("Car alarm! And as usual, absolutely nobody is checking!"),
    ],
    'item_cones': [
        L("Cones! Somebody's nicked them from the roadworks on St Peter's Street!"),
        L("Cones down! Mind you don't wear one home from the Wetherspoons!"),
        L("Tracy here! Mystery cones reported on Church Street! Avoid!", tracy=True),
    ],
    'player_clamped': [
        L("Ha! You've been clamped! Have you tried shouting at it?"),
        L("You're clamped! Ring the council. Open Tuesdays, ten till ten past."),
    ],
    'stolen': [
        L("STOLEN! Right from under their nose! Absolute scenes!",
          "Stolen! Right from under their nose! Absolute scenes!"),
        L("Oh, they've nicked it! That's not parking, that's daylight robbery!"),
        L("Pinched! Somebody's getting a very passive-aggressive note!"),
    ],
    'handbrake_park': [
        L("Handbrake turn, straight into a space! Somebody ring Top Gear!"),
        L("Handbrake park! Your nan's just dropped her custard creams!"),
    ],
    'fake_out': [
        L("Only joking! Keep driving!"),
        L("Ha! Got you! Music's back on, keep circling!"),
        L("Whoops, leaned on the fader! As you were, keep driving!"),
    ],
    # Played over the slow-motion "MUSIC STOPPED!" moment: big and dramatic.
    'music_stopped_big': [
        L("The music... has... STOPPED!", "The music... has... stopped!", speed=1.0),
        L("Silence on Kerbside FM! It's every motor for itself!",
          "Silence on Kerbside F M! It's every motor for itself!", speed=1.15),
        L("STOP THE TUNES! Spaces, people! SPACES!", "Stop the tunes! Spaces, people! Spaces!", speed=1.15),
    ],
    'fast_forward': [
        L("Right, let's speed this up, shall we? Some of us have got a school run!"),
        L("Fast forward! Come on, the film at the Odyssey starts at eight!"),
    ],
    'combo': [
        L("Coins, coins, coins! That's almost an hour on the meter!"),
        L("Combo! You're hoovering up pound coins like a pay and display!"),
    ],
    'new_record': [
        L("New high score! Get it up on the Cathedral noticeboard!"),
        L("A new record! Somebody ring the Herts Advertiser!", "A new record! Somebody ring the Harts Advertiser!"),
    ],
    'level_up': [
        L("Rank up! You've been promoted! Still no parking permit, mind."),
        L("Level up! The traffic wardens are starting to know your name!"),
    ],
    'unlock': [
        L("New motor in the garage! Just don't try parking it on Bernard Street."),
        L("Unlocked! Fresh wheels! The neighbours will be fuming!"),
    ],
    'daily_bonus': [
        L("Daily bonus! Free money! Like finding a pound coin in your trolley!"),
        L("Morning! Your bonus is in, and Hatfield Road is jammed. Again!", tracy=True),
    ],

    # ---- v3: random events (key ev_<id>, 2 variants each) ---------------------------------------
    # Each line says what is happening AND what to do about it, so the player learns the event.
    # Bad for the player
    'ev_dog': [
        L("Cockapoo crossing! Gilet, phone, no rush. Wait!"),
        L("Brake! Cockapoo off to Clarence Park! Just wait!"),
    ],
    'ev_ducks': [
        L("Verulamium ducks! Honk your horn to shoo 'em!", "Verulamium ducks! Honk your horn to shoo them!"),
        L("Duck crossing! Mum and four kids! Give 'em a honk!", "Duck crossing! Mum and four kids! Give them a honk!"),
    ],
    'ev_binday': [
        L("Tracy here! A bin lorry is blocking the street! Go round!", tracy=True),
        L("It's bin day! The lorry's blocking the road. Go round!"),
    ],
    'ev_pothole': [
        L("Massive pothole! Hatfield Road's finest! Steer round it!"),
        L("Huge pothole! You could lose a Thameslink train in there!"),
    ],
    'ev_roadworks': [
        L("Tracy here! Affinity Water roadworks! Stop at the red!", tracy=True),
        L("Temporary lights! Run the red and it's a fine!"),
    ],
    'ev_schoolrun': [
        L("School run! Range Rovers, no indicators! Keep clear!"),
        L("St Albans School's out! Range Rovers! Mind out!"),
    ],
    'ev_speedcam': [
        L("Speed camera! It's twenty in St Albans. Slow down!"),
        L("Camera van! Twenty miles an hour, or say cheese!"),
    ],
    'ev_fog': [
        L("Tracy here! Fog rolling off Verulamium lake! Can't see a thing!", tracy=True),
        L("Fog off the lake! Can't even see the Cathedral!"),
    ],
    'ev_whatsapp': [
        L("Uh oh! You're on the neighbourhood WhatsApp! They want revenge!"),
        L("You're on the Fleetville WhatsApp! Rivals want revenge!"),
    ],
    'ev_suspended': [
        L("Parking bay suspended! Find the new space!"),
        L("Suspended by the council! A new space has opened up!"),
    ],
    # Good for the player
    'ev_campervan': [
        L("Camper van's moved! First time since 2019!",
          "Camper van's moved! First time since twenty nineteen!"),
        L("Miracle! The camper van's moved! Find the gold star!"),
    ],
    'ev_detector': [
        L("Metal detectorist! Coins fly to you like a Roman hoard!"),
        L("You've borrowed a metal detector! Hoover up those coins!"),
    ],
    'ev_coffee': [
        L("Free espresso from Catherine Street! Boost incoming!"),
        L("Free double espresso! And it didn't even cost six quid!"),
    ],
    'ev_permit': [
        L("Residents' permit! You're untouchable! Go on, barge 'em!",
          "Residents' permit! You're untouchable! Go on, barge them!"),
        L("Parking permit! You're untouchable! Very Harpenden!",
          "Parking permit! You're untouchable! Very [Harpenden](/hˈɑːpəndən/)!"),
    ],
    'ev_bluelights': [
        L("Blue lights! Everyone pull over! Except you, apparently!"),
        L("Ambulance! The rivals have pulled over! Go, go, go!"),
    ],
    'ev_ocado': [
        L("Ocado's arrived! The leader's rushed home for the hummus!",
          "[Ocado's](/QkˈɑːdQz/) arrived! The leader's rushed home for the [hummus](/hˈʊməs/)!"),
        L("Ocado's here! One rival's stuck on the doorstep!",
          "[Ocado's](/QkˈɑːdQz/) here! One rival's stuck on the doorstep!"),
    ],
    'ev_bells': [
        L("Cathedral bells! The rivals can't hear themselves think!"),
        L("Bell practice at the Abbey! Rivals all over the place!"),
    ],
    'ev_market': [
        L("It's Charter Market day! Coins are worth double!"),
        L("Market day! Double coins! Two for a fiver!"),
    ],
    'ev_satnav': [
        L("Sat-nav to the rescue! Follow the line to a space!"),
        L("Recalculating! Fast route to a space! Follow it!"),
    ],
    'ev_evri': [
        L("Evri's been! Parcels all over the road! Help yourself!"),
        L("Evri's chucked parcels everywhere! Grab 'em!", "Evri's chucked parcels everywhere! Grab them!"),
    ],
}


# ---------------------------------------------------------------------------
# Synthesis
# ---------------------------------------------------------------------------
_pipe = None


def pipeline():
    global _pipe
    if _pipe is None:
        from kokoro import KPipeline
        _pipe = KPipeline(lang_code='b', repo_id='hexgrad/Kokoro-82M')
    return _pipe


def synth(line, seed):
    import torch
    torch.manual_seed(seed)
    parts = [r.audio.numpy() for r in pipeline()(line['tts'], voice=line['voice'], speed=line['speed'])
             if r.audio is not None]
    return np.concatenate(parts).astype(np.float32)


def trim(a, sr=SR_TTS, thresh_db=-42.0, pad=PAD_S):
    """Trim leading/trailing silence, keep `pad` seconds, short fades to avoid clicks."""
    hop = int(sr * 0.005)
    win = int(sr * 0.02)
    n = max(1, (len(a) - win) // hop + 1)
    rms = np.array([np.sqrt(np.mean(a[i * hop:i * hop + win] ** 2) + 1e-12) for i in range(n)])
    db = 20 * np.log10(rms / (np.max(np.abs(a)) + 1e-9))
    idx = np.where(db > thresh_db)[0]
    if len(idx) == 0:
        return a
    s = max(0, idx[0] * hop - int(pad * sr))
    e = min(len(a), idx[-1] * hop + win + int(pad * sr))
    a = a[s:e].copy()
    f = int(sr * 0.005)
    a[:f] *= np.linspace(0, 1, f)
    a[-f:] *= np.linspace(1, 0, f)
    return a


PRE_CHAIN = ('highpass=f=80:poles=2,'
             'acompressor=threshold=-20dB:ratio=2.5:attack=5:release=90:knee=4:makeup=2,'
             'equalizer=f=3500:t=q:w=1.2:g=2,'
             'equalizer=f=220:t=q:w=1.5:g=-1')


def ff(args):
    return subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-y'] + args,
                          capture_output=True, text=True, check=True, timeout=120)


# NB: ffmpeg 6.1's loudnorm (linear=true) hangs on some short clips and falls back to "dynamic"
# mode whenever the gain would breach the TP ceiling, so we do our own two-pass normalisation:
# measure integrated loudness (EBU R128), apply the gain, then a 4x-oversampled peak limiter
# (oversampled sample peak ~= true peak) a little under the ceiling; re-measure and trim once.
LIMIT_DB = TARGET_TP - 0.5   # headroom for MP3 encoding overshoot


def _limited(gain_db):
    lim = 10 ** (LIMIT_DB / 20)
    return (f'volume={gain_db:.2f}dB,aresample={SR_OUT * 4}:resampler=soxr,'
            f'alimiter=limit={lim:.4f}:attack=1:release=40:level=false:asc=1,'
            f'aresample={SR_OUT}:resampler=soxr')


def process(wav_in, mp3_out, wav_out):
    """Clean-up chain + two-pass loudness normalisation, then MP3 encode. Returns (duration_s, gain_db)."""
    pre = wav_out.replace('.wav', '_pre.wav')
    ff(['-i', wav_in, '-af', f'{PRE_CHAIN},aresample={SR_OUT}:resampler=soxr', '-ac', '1',
        '-c:a', 'pcm_f32le', pre])
    gain = TARGET_LUFS - measure(pre)[0]
    for _ in range(3):
        ff(['-i', pre, '-af', _limited(gain), '-ac', '1', '-ar', str(SR_OUT), '-c:a', 'pcm_s16le', wav_out])
        err = TARGET_LUFS - measure(wav_out)[0]
        if abs(err) < 0.15:
            break
        gain += err
    ff(['-i', wav_out, '-c:a', 'libmp3lame', '-b:a', MP3_BITRATE, '-ac', '1', '-ar', str(SR_OUT),
        '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', mp3_out])
    import soundfile as sf
    info = sf.info(wav_out)
    return info.frames / info.samplerate, gain


def measure(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-i', path, '-af', 'ebur128=peak=true',
                        '-f', 'null', '-'], capture_output=True, text=True)
    s = r.stderr[r.stderr.rfind('Summary'):]
    i = re.search(r'I:\s+(-?[\d.]+) LUFS', s)
    tp = re.search(r'Peak:\s+(-?[\d.]+) dBFS', s)
    return float(i.group(1)) if i else None, float(tp.group(1)) if tp else None


# ---------------------------------------------------------------------------
# Whisper check
# ---------------------------------------------------------------------------
NUM_FIX = [(r'\b97\.4\b', 'ninety seven point four'), (r'\b7:42\b', 'seven forty two'), (r'\b742\b', 'seven forty two'),
           (r'\b120\b', 'a hundred and twenty'), (r'\b10\b', 'ten'), (r'\b8\b', 'eight'),
           (r'\bst\.? albans\b', 'saint albans'), (r'\bcurbside\b', 'kerbside'), (r'\bcurb\b', 'kerb'),
           (r'\bdj\b', 'd j'), (r'\bfm\b', 'f m'), (r'\bsuv\b', 's u v'), (r'\b0\.0\b', 'zero point zero'),
           (r'\b4x4\b', 'four by four'), (r'\b3[:.]?15\b', 'three fifteen'),
           (r"(?<![a-z])'em\b", 'them'), (r'\btracey\b', 'tracy'),
           (r'\b2019\b', 'twenty nineteen'), (r'\bsat[- ]nav\b', 'satnav'), (r'\bhumus\b', 'hummus'),
           # "Evri" (the courier) is pronounced exactly like "every"; Whisper can only spell it the common way
           (r"\bevery's\b", "evri's"), (r'\bharp-enden\b', 'harpenden'),
           (r'\bcampervan', 'camper van'),
           (r'\b15\b', 'fifteen'), (r'\b20\b', 'twenty'), (r'\b27\b', 'twenty seven'),
           (r'\b3\b', 'three'), (r'\b2\b', 'two'), (r'\b1\b', 'one'), (r'\b90%', 'ninety percent'),
           (r'\b90\b', 'ninety'), (r'\b5\b', 'five'), (r'\bok\b', 'okay'), (r'\bbye-bye\b', 'bye bye')]


def norm(s):
    s = s.lower().replace('’', "'")
    for a, b in NUM_FIX:
        s = re.sub(a, b, s)
    s = re.sub(r"[^a-z0-9' ]+", ' ', s.replace('-', ' '))
    s = re.sub(r"'s\b", 's', s)  # possessive vs plural ("lorry's" / "lorries") is inaudible
    s = re.sub(r"ies\b", 'ys', s)
    return [w.strip("'") for w in s.split() if w.strip("'")]


def similarity(a, b):
    return SequenceMatcher(None, norm(a), norm(b)).ratio()


_whisper = None


def transcribe(path):
    global _whisper
    from faster_whisper import WhisperModel
    if _whisper is None:
        _whisper = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=4)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    segs, _ = _whisper.transcribe(np.frombuffer(raw, np.float32), beam_size=5, language='en')
    return ' '.join(s.text.strip() for s in segs)


# ---------------------------------------------------------------------------
def build_manifest(out_dir):
    import soundfile as sf  # noqa
    lines = {}
    for key, items in LINES.items():
        arr = []
        for i, line in enumerate(items, 1):
            fn = f'{key}_{i}.mp3'
            p = os.path.join(out_dir, fn)
            if not os.path.exists(p):
                continue
            dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of',
                                        'default=nw=1:nk=1', p], capture_output=True, text=True).stdout)
            e = {'file': fn, 'text': line['text'], 'dur': round(dur, 2)}
            if line['speaker']:
                e['speaker'] = line['speaker']
                e['voice'] = line['voice']
            arr.append(e)
        lines[key] = arr
    man = {
        'voice': MAIN_VOICE,
        'speed': MAIN_SPEED,
        'secondaryVoice': SIDE_VOICE,
        'secondarySpeaker': SIDE_NAME,
        'model': 'Kokoro-82M (Apache-2.0, hexgrad)',
        'format': f'mp3 mono {SR_OUT} Hz {MP3_BITRATE}bps CBR, {TARGET_LUFS} LUFS, {TARGET_TP} dBTP',
        'notes': 'countdown = one combined "Three... two... one... DRIVE!" clip; count_3/count_2/count_1/count_go '
                 'are single words for timer-synced playback. Entries with "speaker" use the secondary voice.',
        'lines': lines,
    }
    with open(os.path.join(out_dir, 'voice.json'), 'w') as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
        f.write('\n')
    return man


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--verify', action='store_true')
    ap.add_argument('--verify-only', action='store_true')
    ap.add_argument('--manifest-only', action='store_true')
    ap.add_argument('--out', default=OUT_DIR)
    ap.add_argument('--work', default=os.path.join(tempfile.gettempdir(), 'kerb_voice_work'))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    os.makedirs(a.work, exist_ok=True)
    only = set(filter(None, a.only.split(',')))
    keys = [k for k in LINES if not only or k in only]

    if not a.manifest_only and not a.verify_only:
        import soundfile as sf
        for key in keys:
            for i, line in enumerate(LINES[key], 1):
                name = f'{key}_{i}'
                seed = int(hashlib.md5(name.encode()).hexdigest()[:8], 16)
                audio = trim(synth(line, seed))
                raw = os.path.join(a.work, name + '_raw.wav')
                sf.write(raw, audio, SR_TTS, subtype='FLOAT')
                dur, typ = process(raw, os.path.join(a.out, name + '.mp3'), os.path.join(a.work, name + '_out.wav'))
                I, tp = measure(os.path.join(a.out, name + '.mp3'))
                print(f'{name:16s} {dur:5.2f}s  gain={typ:+5.1f}dB I={I} TP={tp}  [{line["voice"]}] {line["text"]}', flush=True)

    if a.verify or a.verify_only:
        report = []
        for key in keys:
            for i, line in enumerate(LINES[key], 1):
                p = os.path.join(a.out, f'{key}_{i}.mp3')
                heard = transcribe(p)
                sim = similarity(line['text'], heard)
                flag = 'OK ' if sim >= 0.85 else 'BAD'
                msg = f'{flag} {sim:.2f} {key}_{i}\n    want: {line["text"]}\n    got : {heard}'
                print(msg, flush=True)
                report.append({'clip': f'{key}_{i}', 'sim': round(sim, 3), 'want': line['text'], 'got': heard})
        with open(os.path.join(a.work, 'whisper_report.json'), 'w') as f:
            json.dump(report, f, indent=1)

    man = build_manifest(a.out)
    n = sum(len(v) for v in man['lines'].values())
    size = sum(os.path.getsize(os.path.join(a.out, f)) for f in os.listdir(a.out))
    print(f'{n} clips, folder size {size / 1e6:.2f} MB')


if __name__ == '__main__':
    sys.exit(main())
