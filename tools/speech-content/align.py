#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Zero-model cue aligner: self-anchored silence-gap boundary DP with optional window anchor.

Usage: python3 align.py <audio.mp3> <in.json> <out.json>
in.json: {"cues": [{"text": "..."}], "window": [startSec, endSec] | null} or a bare list of cues.
"""
import array
import json
import math
import os
import re
import subprocess
import sys
import tempfile

VOWEL_GROUPS = re.compile(r'[aeiouy]+')


def count_syllables_word(w):
    w = re.sub(r'[^a-z]', '', w.lower())
    if not w:
        return 0
    n = len(VOWEL_GROUPS.findall(w))
    if w.endswith('e') and not w.endswith(('ee', 'ye', 'le')) and n > 1 and w[-2] not in 'aeiouy':
        n -= 1
    if w.endswith('ed') and len(w) >= 4 and w[-3] in 'td':
        n += 1
    return max(1, n)


def syllables(text):
    total = 0
    for w in re.findall(r"[A-Za-z']+", text.lower()):
        parts = w.split("'")
        n = count_syllables_word(parts[0])
        for suf in parts[1:]:
            if suf:
                n += max(1, len(VOWEL_GROUPS.findall(suf)))
        total += n
    return max(1, total)


def compute_rms(mp3):
    dur = float(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1', mp3
    ]).decode().strip())
    tmp = tempfile.NamedTemporaryFile(suffix='.pcm', delete=False)
    tmp.close()
    try:
        subprocess.check_call(['ffmpeg', '-v', 'error', '-y', '-i', mp3, '-ac', '1', '-ar', '16000', '-f', 's16le', tmp.name])
        raw = open(tmp.name, 'rb').read()
    finally:
        try:
            os.remove(tmp.name)
        except OSError:
            pass
    nfr = len(raw) // 320
    arr = array.array('h', raw[:nfr * 320])
    rms = [(sum(v * v for v in arr[i * 160:(i + 1) * 160]) / 160) ** 0.5 for i in range(nfr)]
    return dur, rms


def find_gaps(rms, min_gap=0.20):
    n = len(rms)
    sr = sorted(rms)
    pk = sr[int(n * 0.95)] if sr else 1.0
    fl = sr[int(n * 0.05)] if sr else 1.0
    thr = max(pk * 0.16, fl + (pk - fl) * 0.14)
    min_f = int(min_gap * 100)
    gaps = []
    i = 0
    while i < n:
        if rms[i] <= thr:
            j = i
            while j < n and rms[j] <= thr:
                j += 1
            if j - i >= min_f:
                gaps.append((i * 0.01, j * 0.01, (j - i) * 0.01))
            i = j
        else:
            i += 1
    return gaps


def solve_global(rms, syl, window=None, sps_prior=3.0):
    dur = len(rms) * 0.01
    n = len(syl)
    gaps = find_gaps(rms, 0.20)
    b = [(0.0, 0.0, 0.0)] + [(ge, gs, gd) for (gs, ge, gd) in gaps] + [(dur, dur, 0.0)]
    M = len(b) - 1

    L = []
    for s in range(n):
        row = {}
        for u in range(0, M):
            st = b[u][0]
            for v in range(u + 1, M + 1):
                en = b[v][1]
                d = en - st
                if d < max(0.35, syl[s] / (sps_prior * 1.90)) or d > syl[s] / (sps_prior * 0.50):
                    continue
                rate = syl[s] / d
                c = (math.log(rate / sps_prior)) ** 2 * 5.0
                if v != M:
                    c -= 0.42 * min(b[v][2], 1.4)
                row.setdefault(u, []).append((v, c))
        L.append(row)

    if window and len(window) >= 2 and window[0] is not None:
        u_cands = [k for k in range(1, M) if abs(b[k][0] - float(window[0])) < 1.5]
        if not u_cands:
            u_cands = [0]
    else:
        u_cands = [k for k in range(0, M) if b[k][2] >= 0.35 or k == 0]

    if window and len(window) >= 2 and window[1] is not None:
        v_cands = [k for k in range(1, M + 1) if abs(b[k][1] - float(window[1])) < 2.0]
        if not v_cands:
            v_cands = [M]
    else:
        v_cands = [k for k in range(1, M + 1) if b[k][2] >= 0.35 or k == M]

    best = None
    for u0 in u_cands:
        dp = {u0: (0.0, [])}
        for s in range(n):
            nd = {}
            row = L[s]
            for u, (pv, path) in dp.items():
                for v, c in row.get(u, ()):
                    tot = pv + c
                    old = nd.get(v)
                    if old is None or tot < old[0]:
                        nd[v] = (tot, path + [u])
            if not nd:
                dp = {}
                break
            if len(nd) > 500:
                nd = dict(sorted(nd.items(), key=lambda kv: kv[1][0])[:500])
            dp = nd
        for vN in v_cands:
            if vN <= u0 or vN not in dp:
                continue
            tot, path = dp[vN]
            if len(path) != n:
                continue
            bonus = 0.0
            if u0 != 0:
                bonus += min(b[u0][2], 2.5) * 0.35
            if vN != M:
                bonus += min(b[vN][2], 2.5) * 0.35
            score = (tot - bonus) / n
            if best is None or score < best[0]:
                best = (score, path + [vN])

    if best is None:
        return None

    bnds = best[1]
    cues = []
    prev_en = 0.0
    for i in range(n):
        u, v = bnds[i], bnds[i + 1]
        st = b[u][0]
        en = b[v][1]
        st = max(0.0, st - 0.05) if i == 0 else max(st - 0.03, prev_en)
        en = en + (0.10 if i == n - 1 else 0.05)
        en = max(en, st + 0.2)
        prev_en = en
        cues.append({'start': round(st, 2), 'end': round(en, 2)})
    return cues


def align(mp3, lines, window=None):
    texts = [l['text'] if isinstance(l, dict) else str(l) for l in lines]
    syl = [float(syllables(t)) for t in texts]
    dur, rms = compute_rms(mp3)
    best = None
    for prior in (2.4, 2.9, 3.4, 4.0):
        cues = solve_global(rms, syl, window, prior)
        if cues is None:
            continue
        # consistency of syllable rates (penalize huge spread)
        spms = [s / max(0.2, c['end'] - c['start']) * 60 for s, c in zip(syl, cues)]
        spread = (max(spms) - min(spms)) / max(1.0, sum(spms) / len(spms))
        cost = spread + abs(prior - 3.0) * 0.03
        if best is None or cost < best[0]:
            best = (cost, cues)
    if best is None:
        raise RuntimeError('no feasible alignment')
    cues = best[1]
    for s, out in zip(syl, cues):
        d = max(0.2, out['end'] - out['start'])
        out['syllables'] = int(round(s))
        out['spm'] = round(s / d * 60)
    return {
        'duration': round(dur, 2),
        'windowStart': cues[0]['start'],
        'windowEnd': cues[-1]['end'],
        'startValleyDb': 0,
        'endValleyDb': 0,
        'cues': cues,
    }


def main():
    mp3, cin, cout = sys.argv[1], sys.argv[2], sys.argv[3]
    payload = json.load(open(cin, encoding='utf-8'))
    if isinstance(payload, dict):
        lines = payload['cues']
        window = payload.get('window')
    else:
        lines = payload
        window = None
    res = align(mp3, lines, window)
    with open(cout, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=2)
    print(json.dumps(res, ensure_ascii=False))


if __name__ == '__main__':
    main()
