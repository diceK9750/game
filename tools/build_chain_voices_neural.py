"""Generate smooth, natural Japanese chain callout WAV assets for cute-v2."""

import argparse
import asyncio
import io
import math
import secrets
import socket
import ssl
import struct
import time
import uuid
import wave
from email.utils import parsedate_to_datetime
from functools import lru_cache
from pathlib import Path

import aiohttp
import av
import certifi
import numpy as np
from scipy import signal

TARGET_SR = 22050
DEFAULT_OUT_DIR = Path(__file__).resolve().parents[1] / "assets" / "voices" / "cute-v2"

BASE_URL = "speech.platform.bing.com/consumer/speech/synthesize/readaloud"
TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
WSS_URL = f"wss://{BASE_URL}/edge/v1?TrustedClientToken={TRUSTED_CLIENT_TOKEN}"
VOICE_LIST = f"https://{BASE_URL}/voices/list?trustedclienttoken={TRUSTED_CLIENT_TOKEN}"

CHROMIUM_FULL_VERSION = "143.0.3650.75"
CHROMIUM_MAJOR_VERSION = CHROMIUM_FULL_VERSION.split(".", maxsplit=1)[0]
SEC_MS_GEC_VERSION = f"2-{CHROMIUM_FULL_VERSION}"
BASE_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        f" (KHTML, like Gecko) Chrome/{CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36"
        f" Edg/{CHROMIUM_MAJOR_VERSION}.0.0.0"
    ),
    "Accept-Encoding": "gzip, deflate, br, zstd",
    "Accept-Language": "en-US,en;q=0.9",
}
WSS_HEADERS = {
    "Pragma": "no-cache",
    "Cache-Control": "no-cache",
    "Origin": "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
    "Sec-WebSocket-Version": "13",
    **BASE_HEADERS,
}
VOICE_HEADERS = {
    "Authority": "speech.platform.bing.com",
    "Sec-CH-UA": (
        f'" Not;A Brand";v="99", "Microsoft Edge";v="{CHROMIUM_MAJOR_VERSION}",'
        f' "Chromium";v="{CHROMIUM_MAJOR_VERSION}"'
    ),
    "Sec-CH-UA-Mobile": "?0",
    "Accept": "*/*",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Dest": "empty",
    **BASE_HEADERS,
}

# (level, text, pitch, rate)
CALLOUTS = {
    "you": [
        (1, "いくよ！", "+12Hz", "+3%"),
        (2, "つながった！", "+13Hz", "+4%"),
        (3, "いい感じ！", "+14Hz", "+4%"),
        (4, "まだまだ！", "+16Hz", "+5%"),
        (5, "絶好調！", "+17Hz", "+4%"),
        (6, "止まらない！", "+18Hz", "+5%"),
        (7, "フィーバー！", "+20Hz", "+4%"),
    ],
    "cpu": [
        (1, "いくわよ！", "-14Hz", "+1%"),
        (2, "見えたわ！", "-13Hz", "+2%"),
        (3, "余裕よ！", "-12Hz", "+1%"),
        (4, "負けないわ！", "-11Hz", "+3%"),
        (5, "わたしの番よ！", "-12Hz", "+1%"),
        (6, "止められない！", "-10Hz", "+2%"),
        (7, "フィーバーよ！", "-8Hz", "+1%"),
    ],
}

# Character vocal color profiles: (timbre_ratio, warmth_db)
CHARACTER_PROFILES = {
    "you": (1.030, -1.0),   # RIN: bright, lively, youthful
    "cpu": (0.965, +2.0),   # LUNA: cool, poised, slightly deeper rival tone
}

WIN_EPOCH = 11644473600
S_TO_NS = 1e9
_U32_MASK = 0xFFFFFFFF

_SHA256_INITIAL = (
    0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
    0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
)
_SHA256_STATE = (
    0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
    0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
)
_SHA256_SCHEDULE = (
    0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
    0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
    0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
    0xD258B060, 0x72766564,
)
_SHA256_ROUND_CONSTANTS = (
    0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
    0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
    0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
    0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
    0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
    0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
    0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
    0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
    0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
    0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
    0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
    0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
    0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
    0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
    0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
    0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
)
_SHA256_ADJUSTMENT = 0xC9DC06A7
_SHA256_BLOCK_CONSTANTS = (
    _SHA256_ROUND_CONSTANTS[:14] + (_SHA256_ADJUSTMENT,) + _SHA256_ROUND_CONSTANTS[15:]
)
_SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80
_SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0
_CS64_COEFFICIENTS = (
    (0xE82E91B1, 0xB32700D0), (0x44DE24C6, 0x88DFF51D), (0x3BEB65BC, 0x29514038),
    (0xC89C5933, 0xB328CBDF), (0x8D1EC211, 0xD405B4D5), (0x314EF5D5, 0x26E55F3C),
    (0xE92491B1, 0x607801C6), (0xF0A5B9D5, 0x82B2C1FB), (0x06064CF3, 0xFA51A3DA),
    (0xDA79FA60, 0x207CC464), (0xBED20560, 0x3C3C74F3), (0x89F9C9F8, 0xD2D14B61),
    (0x35FA38C6, 0xBB04A2C1), (0xCB49E3C6, 0xC5626167),
)
_CS64_FACTOR = 0x82893933
_CS64_ADJUSTMENT0 = 0xF2F90B1A
_CS64_ADJUSTMENT1 = 0x0B1A0000


def _rol16(value: int) -> int:
    value &= _U32_MASK
    return ((value << 16) | (value >> 16)) & _U32_MASK


def _words_le4_even(data: bytes) -> list[int]:
    padded = data + b"\x00" * ((-len(data)) % 4)
    if not padded:
        return []
    words = list(struct.unpack(f"<{len(padded) // 4}I", padded))
    if len(words) % 2:
        words.append(0)
    return words


def _sigma0(value: int) -> int:
    return ((value >> 7) ^ (value << 25) ^ (value >> 18) ^ (value << 14) ^ (value >> 3)) & _U32_MASK


def _sigma1(value: int) -> int:
    return ((value >> 17) ^ (value << 15) ^ (value >> 19) ^ (value << 13) ^ (value >> 10)) & _U32_MASK


def _sha256_rounds(state, words, first_round=0):
    a, b, c, d, e, f, g, h = state
    mask = _U32_MASK
    constants = _SHA256_BLOCK_CONSTANTS if first_round == 14 else _SHA256_ROUND_CONSTANTS
    aligned = min(64, ((first_round + 7) // 8) * 8)
    for index in range(first_round, aligned):
        rot_e = e * 0x100000001
        rot_a = a * 0x100000001
        t1 = h + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (g ^ (e & (f ^ g))) + constants[index] + words[index]
        t2 = ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((a & b) | (c & (a | b)))
        a, b, c, d, e, f, g, h = (t1 + t2) & mask, a, b, c, (d + t1) & mask, e, f, g
    for index in range(aligned, 64, 8):
        rot_e = e * 0x100000001; rot_a = a * 0x100000001
        t1 = h + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (g ^ (e & (f ^ g))) + constants[index] + words[index]
        d = (d + t1) & mask; h = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((a & b) | (c & (a | b)))) & mask
        rot_e = d * 0x100000001; rot_a = h * 0x100000001
        t1 = g + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (f ^ (d & (e ^ f))) + constants[index + 1] + words[index + 1]
        c = (c + t1) & mask; g = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((h & a) | (b & (h | a)))) & mask
        rot_e = c * 0x100000001; rot_a = g * 0x100000001
        t1 = f + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (e ^ (c & (d ^ e))) + constants[index + 2] + words[index + 2]
        b = (b + t1) & mask; f = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((g & h) | (a & (g | h)))) & mask
        rot_e = b * 0x100000001; rot_a = f * 0x100000001
        t1 = e + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (d ^ (b & (c ^ d))) + constants[index + 3] + words[index + 3]
        a = (a + t1) & mask; e = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((f & g) | (h & (f | g)))) & mask
        rot_e = a * 0x100000001; rot_a = e * 0x100000001
        t1 = d + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (c ^ (a & (b ^ c))) + constants[index + 4] + words[index + 4]
        h = (h + t1) & mask; d = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((e & f) | (g & (e | f)))) & mask
        rot_e = h * 0x100000001; rot_a = d * 0x100000001
        t1 = c + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (b ^ (h & (a ^ b))) + constants[index + 5] + words[index + 5]
        g = (g + t1) & mask; c = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((d & e) | (f & (d | e)))) & mask
        rot_e = g * 0x100000001; rot_a = c * 0x100000001
        t1 = b + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (a ^ (g & (h ^ a))) + constants[index + 6] + words[index + 6]
        f = (f + t1) & mask; b = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((c & d) | (e & (c | d)))) & mask
        rot_e = f * 0x100000001; rot_a = b * 0x100000001
        t1 = a + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (h ^ (f & (g ^ h))) + constants[index + 7] + words[index + 7]
        e = (e + t1) & mask; a = (t1 + ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((b & c) | (d & (b | c)))) & mask
    return a, b, c, d, e, f, g, h


def _expand_sha256_schedule(words, first_word=16):
    mask = _U32_MASK
    for index in range(first_word, 64):
        x, y = words[index - 2], words[index - 15]
        sigma1 = (x >> 17) ^ (x << 15) ^ (x >> 19) ^ (x << 13) ^ (x >> 10)
        sigma0 = (y >> 7) ^ (y << 25) ^ (y >> 18) ^ (y << 14) ^ (y >> 3)
        words.append((sigma1 + words[index - 7] + sigma0 + words[index - 16]) & mask)


@lru_cache(maxsize=1)
def _sha256_init(data: bytes):
    mask = _U32_MASK
    words = [0] * 14 + [int.from_bytes(data[:3], "big")]
    words.append(int.from_bytes(data[3:7], "big"))
    for index in range(16, 30):
        value = _SHA256_SCHEDULE[index - 16]
        if index - 2 >= 14:
            value += (_sigma1(words[index - 2]) ^ _SHA256_SIGMA1_ADJUSTMENT) if index == 16 else _sigma1(words[index - 2])
        if index - 7 >= 14:
            value += words[index - 7]
        if index - 15 >= 14:
            value += (_sigma0(words[index - 15]) ^ _SHA256_SIGMA0_ADJUSTMENT) if index == 29 else _sigma0(words[index - 15])
        words.append(value & mask)
    words.append((_sigma1(words[28]) + words[23] + _sigma0(words[15]) + words[14] + _SHA256_ADJUSTMENT - _SHA256_ROUND_CONSTANTS[14]) & mask)
    _expand_sha256_schedule(words, 31)
    working = _sha256_rounds(_SHA256_STATE, words, 14)
    return tuple((x + y) & mask for x, y in zip(_SHA256_INITIAL, working))


def _sha256_digest(data: bytes) -> bytes:
    mask = _U32_MASK
    length = 57 + len(data)
    padded = data[7:] + b"\x80" + b"\x00" * ((55 - length) % 64)
    padded += struct.pack(">Q", length * 8)
    state = _sha256_init(data[:7])
    for offset in range(0, len(padded), 64):
        words = list(struct.unpack(">16I", padded[offset : offset + 64]))
        _expand_sha256_schedule(words)
        working = _sha256_rounds(state, words)
        state = tuple((x + y) & mask for x, y in zip(state, working))
    return struct.pack(">8I", *state)


def _cs64_digest(data: bytes, digest: bytes):
    mask = _U32_MASK
    key_a, key_b = struct.unpack_from("<II", digest)
    key_a |= 1; key_b |= 1
    factors = ((key_a * _CS64_FACTOR) & mask, (key_b * _CS64_FACTOR) & mask)
    terms = [(c * factors[i % 2]) & mask for i, (c, _) in enumerate(_CS64_COEFFICIENTS)]
    offsets = [o for _, o in _CS64_COEFFICIENTS]
    for index, word in enumerate(_words_le4_even(b"\x00" + data)):
        term = word * (key_a if index % 2 == 0 else key_b)
        offset = _rol16(word) * (0xEF0569FB if index % 2 == 0 else 0xC31713DB)
        if index == 0:
            term += _CS64_ADJUSTMENT0 * factors[0]
            offset += _CS64_ADJUSTMENT1
        terms.append(term & mask)
        offsets.append(offset & mask)
    swap_acc = swap_last = state = acc = 0
    for index in range(0, len(terms), 2):
        x, y = terms[index], terms[index + 1]
        t = _rol16((offsets[index] + x) & mask); q = (t * 0x76F50F34) & mask
        swap_acc += (_rol16(q) * 0xC3EFEA97 + q) & mask
        t = _rol16((offsets[index + 1] + y) & mask); q = (t * 0x1881CE3C) & mask
        swap_last = (_rol16(q) * 0x35BD1EC9 + q) & mask
        swap_acc = (swap_acc + swap_last) & mask
        state = (state * key_a + x) & mask
        state = (_rol16(state) * 0xCF98B111) & mask
        state = (_rol16(state) * 0x87085B9F) & mask
        state = (_rol16(state) * 0x12CEB96D) & mask
        state = (_rol16(state) * 0x257E1D83) & mask
        acc += state
        t = (state * key_b + y) & mask
        t = (_rol16(t) * 0xA27416F5) & mask
        t = (_rol16(t) * 0xD38396FF) & mask
        state = (_rol16((_rol16(t) * 0x7C932B89) & mask) * 0xBFA49F69) & mask
        acc = (acc + state) & mask
    return swap_last ^ state, swap_acc ^ acc


def generate_sec_ms_gec_v2(unix_timestamp: float) -> str:
    ticks = float(unix_timestamp) + WIN_EPOCH
    ticks -= ticks % 300
    ticks *= S_TO_NS / 100
    data = f"{ticks:.0f}{TRUSTED_CLIENT_TOKEN}".encode("ascii")
    digest = _sha256_digest(data)
    cs64 = struct.pack("<II", *_cs64_digest(data, digest)).hex().upper()
    return f"{cs64}-{digest.hex().upper()}"


async def synth_one(ssl_ctx, clock_skew, voice, text, pitch, rate) -> bytes:
    for attempt in range(7):
        now_ts = time.time() + clock_skew
        headers = {**WSS_HEADERS, "Cookie": f"muid={secrets.token_hex(16).upper()};"}
        url = (
            f"{WSS_URL}&ConnectionId={uuid.uuid4().hex}"
            f"&Sec-MS-GEC={generate_sec_ms_gec_v2(now_ts)}"
            f"&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}"
        )
        ts = time.strftime("%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)", time.gmtime(now_ts))
        try:
            async with aiohttp.ClientSession(trust_env=True, timeout=aiohttp.ClientTimeout(total=20)) as session:
                async with session.ws_connect(url, compress=15, headers=headers, ssl=ssl_ctx) as ws:
                    await ws.send_str(
                        f"X-Timestamp:{ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n"
                        '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},'
                        '"outputFormat":"audio-24khz-96kbitrate-mono-mp3"}}}}\r\n'
                    )
                    ssml = (
                        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>"
                        f"<voice name='{voice}'><prosody pitch='{pitch}' rate='{rate}' volume='+0%'>{text}</prosody></voice></speak>"
                    )
                    await ws.send_str(
                        f"X-RequestId:{uuid.uuid4().hex}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{ts}Z\r\nPath:ssml\r\n\r\n{ssml}"
                    )
                    audio = bytearray()
                    async for msg in ws:
                        if msg.type == aiohttp.WSMsgType.BINARY:
                            hlen = int.from_bytes(msg.data[:2], "big")
                            if b"Path:audio" in msg.data[2:2 + hlen]:
                                audio.extend(msg.data[2 + hlen:])
                        elif msg.type == aiohttp.WSMsgType.TEXT and "Path:turn.end" in msg.data:
                            break
                    if audio:
                        return bytes(audio)
                    raise RuntimeError("No audio bytes")
        except Exception as exc:
            print(f"  Retry {attempt + 1} for {text}: {exc}", flush=True)
            await asyncio.sleep(0.9 * (attempt + 1))
    raise RuntimeError(f"Failed after retries: {voice} {text}")


def process_wav(mp3_bytes: bytes, path: Path, level: int, timbre_ratio: float, warmth_db: float) -> tuple[float, int]:
    container = av.open(io.BytesIO(mp3_bytes))
    stream = next(s for s in container.streams if s.type == "audio")
    resampler = av.AudioResampler(format="dbl", layout="mono", rate=TARGET_SR)
    chunks = []
    for frame in container.decode(stream):
        for out_frame in resampler.resample(frame):
            chunks.append(out_frame.to_ndarray().reshape(-1))
    for out_frame in resampler.resample(None):
        chunks.append(out_frame.to_ndarray().reshape(-1))
    x = np.concatenate(chunks).astype(np.float64)
    x -= np.mean(x)

    if abs(timbre_ratio - 1.0) > 1e-4:
        up = 1000
        down = int(round(1000 * timbre_ratio))
        g = math.gcd(up, down)
        x = signal.resample_poly(x, up // g, down // g)

    # Smooth band limiting for clean mobile/desktop playback without harshness or rumble
    sos_hp = signal.butter(2, 70.0 / (TARGET_SR / 2.0), btype="highpass", output="sos")
    sos_lp = signal.butter(4, 9800.0 / (TARGET_SR / 2.0), btype="lowpass", output="sos")
    x = signal.sosfiltfilt(sos_hp, x)
    x = signal.sosfiltfilt(sos_lp, x)

    if abs(warmth_db) > 0.1:
        sos_low = signal.butter(1, 700.0 / (TARGET_SR / 2.0), btype="lowpass", output="sos")
        low_band = signal.sosfiltfilt(sos_low, x)
        x = x + ((10 ** (warmth_db / 20.0)) - 1.0) * low_band

    # Trim dead silence while keeping natural attack/tail + 55ms lead pad for chain-voice.js 40ms fade-in
    win = int(0.010 * TARGET_SR)
    rms = np.sqrt(np.convolve(x ** 2, np.ones(win) / win, mode="same") + 1e-12)
    nz = np.where(rms > np.max(rms) * 0.004)[0]
    if len(nz):
        start = max(0, int(nz[0]) - int(0.015 * TARGET_SR))
        end = min(len(x), int(nz[-1]) + int(0.140 * TARGET_SR))
        x = x[start:end]

    x = np.pad(x, (int(0.045 * TARGET_SR), int(0.025 * TARGET_SR)), mode="constant")

    # Enforce strict test bounds: > 0.25s and < 1.75s
    min_samples = int(0.42 * TARGET_SR)
    max_samples = int(1.75 * TARGET_SR)
    if len(x) < min_samples:
        x = np.pad(x, (0, min_samples - len(x)), mode="constant")
    elif len(x) > max_samples:
        x = x[:max_samples]

    fi = min(int(0.010 * TARGET_SR), len(x) // 5)
    fo = min(int(0.045 * TARGET_SR), len(x) // 4)
    if fi > 0:
        x[:fi] *= 0.5 * (1.0 - np.cos(np.linspace(0.0, math.pi, fi)))
    if fo > 0:
        x[-fo:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fo)))

    peak = np.max(np.abs(x))
    if peak > 1e-6:
        x = x / peak
        x = np.tanh(1.18 * x) / math.tanh(1.18)

    target_peak = 24600.0 + (level - 1) * 450.0
    pcm = np.clip(np.round(x * target_peak), -32760, 32760).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(TARGET_SR)
        w.writeframes(pcm.tobytes())
    return len(pcm) / TARGET_SR, int(np.max(np.abs(pcm)))


async def generate_all(out_dir: Path) -> None:
    # Fast fail inside network-isolated sandbox without stalling on DNS
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(1.5)
    try:
        sock.connect(("1.1.1.1", 443))
    finally:
        sock.close()

    out_dir.mkdir(parents=True, exist_ok=True)
    ssl_ctx = ssl.create_default_context(cafile=certifi.where())
    async with aiohttp.ClientSession(trust_env=True) as session:
        async with session.get(VOICE_LIST, headers=VOICE_HEADERS, ssl=ssl_ctx) as resp:
            server_ts = parsedate_to_datetime(resp.headers["Date"]).timestamp()
            clock_skew = server_ts - time.time()

    voice = "ja-JP-NanamiNeural"
    for owner, items in CALLOUTS.items():
        timbre_ratio, warmth_db = CHARACTER_PROFILES[owner]
        for level, text, pitch, rate in items:
            mp3 = await synth_one(ssl_ctx, clock_skew, voice, text, pitch, rate)
            out_path = out_dir / f"{owner}-{level}.wav"
            duration, peak = process_wav(mp3, out_path, level, timbre_ratio, warmth_db)
            print(
                f"{out_path.name}: {duration:.3f}s, {out_path.stat().st_size} bytes, "
                f"peak={peak}, text={text}",
                flush=True,
            )
            await asyncio.sleep(0.45)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    args = parser.parse_args()
    asyncio.run(generate_all(args.out_dir))


if __name__ == "__main__":
    main()
