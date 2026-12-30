#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""英文朗读内容一键构建与发布（零大模型）。

用法：
  python tools/speech_publish.py                # 对齐 + 构建 + 上传服务器 + 公网 HTTPS 校验
  python tools/speech_publish.py --dry-run      # 只在本地生成 dist，不上传
  python tools/speech_publish.py --only id1,id2 # 只处理指定篇目（其余沿用本地构建缓存）
  python tools/speech_publish.py --only-new     # 预留同 --only

原理：
  - 音频文件名带 mp3 sha256 前 10 位（内容变了 URL 就变，Cloudflare 86400 缓存永远不会发旧音频）。
  - 详情 JSON 带 rev（内容哈希），客户端按 rev 失效缓存。
  - index.json 的 version 由服务端发布时间戳生成（客户端绝不写死版本），客户端请求带 ?_=ts 破 CDN 缓存。
  - 上传方式与题库 deploy_exam_tar.py 一致：tar.gz 单包 SFTP → 服务器解包到 /home/point/couple/uploads/speech。
"""
import hashlib
import io
import json
import os
import shutil
import sys
import tarfile
import time
import urllib.request
from datetime import datetime, timezone

import paramiko

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SRC_DIR = os.path.join(HERE, 'speech-content')
ITEMS_DIR = os.path.join(SRC_DIR, 'items')
ALIGN_PY = os.path.join(SRC_DIR, 'align.py')
DEFAULT_RAW_DIR = os.path.normpath(os.path.join(os.path.dirname(REPO), 'speech-raw'))
DEFAULT_SECRET = r'D:\00-Workspace\Projects\_live\.secrets\point-server.txt'
REMOTE_DIR = '/home/point/couple/uploads/speech'
PUBLIC_BASE = 'https://hhxpoint.me/couple-api/files/speech'

CATEGORIES = [
    {'key': 'all', 'label': '全部'},
    {'key': 'poem', 'label': '经典诗歌'},
    {'key': 'speech', 'label': '经典演讲'},
    {'key': 'prose', 'label': '名篇散文'},
]

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')


def load_server_conf():
    kv = {}
    sf = os.environ.get('POINT_SECRET_FILE', DEFAULT_SECRET)
    if os.path.exists(sf):
        for line in open(sf, encoding='utf-8'):
            line = line.strip()
            if ':' in line and not line.startswith('#'):
                k, v = line.split(':', 1)
                kv[k.strip().lower()] = v.strip().strip('"').strip("'")
    host = os.environ.get('POINT_HOST') or kv.get('host') or '20.98.97.86'
    user = os.environ.get('POINT_USER') or kv.get('user') or 'point'
    pwd = os.environ.get('POINT_PASS') or kv.get('password')
    if not pwd:
        raise RuntimeError('缺少服务器密码：请配置 POINT_PASS 环境变量或 POINT_SECRET_FILE')
    return host, user, pwd


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def ensure_local_mp3(meta, raw_dir):
    local = os.path.join(raw_dir, meta['rawFile'])
    if os.path.exists(local) and os.path.getsize(local) > 20000:
        return local
    url = meta.get('downloadUrl')
    if not url:
        raise RuntimeError('缺少本地音频且无 downloadUrl: ' + meta['id'])
    os.makedirs(raw_dir, exist_ok=True)
    print('下载缺失原声 %s ...' % meta['id'])
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    data = urllib.request.urlopen(req, timeout=120).read()
    open(local, 'wb').write(data)
    return local


def align_remote(ssh, sftp, meta, local_mp3, raw_dir, force=False):
    cache_dir = os.path.join(raw_dir, 'build', 'align-cache')
    os.makedirs(cache_dir, exist_ok=True)
    mp3_sha = sha256_bytes(open(local_mp3, 'rb').read())
    lines_sig = sha256_bytes(json.dumps({'lines': meta['lines'], 'window': meta.get('windowHint')}, ensure_ascii=False, sort_keys=True).encode('utf-8'))
    cache_file = os.path.join(cache_dir, '%s.json' % meta['id'])
    if not force and os.path.exists(cache_file):
        c = json.load(open(cache_file, encoding='utf-8'))
        if c.get('mp3Sha') == mp3_sha and c.get('linesSig') == lines_sig:
            print('[%s] 复用对齐缓存（音频与文稿未变）' % meta['id'])
            return c['result']

    remote_dir = '/home/point/speech-tools'
    ssh.exec_command('mkdir -p %s' % remote_dir)[1].read()
    sftp.put(ALIGN_PY, remote_dir + '/align.py')

    tmp_mp3 = '/tmp/speech-pub-%s.mp3' % meta['id']
    tmp_in = '/tmp/speech-pub-%s-in.json' % meta['id']
    tmp_out = '/tmp/speech-pub-%s-out.json' % meta['id']
    sftp.put(local_mp3, tmp_mp3)
    cues_in = {'cues': [{'text': l['text']} for l in meta['lines']], 'window': meta.get('windowHint')}
    sftp.putfo(io.BytesIO(json.dumps(cues_in).encode('utf-8')), tmp_in)

    cmd = 'python3 %s/align.py %s %s %s' % (remote_dir, tmp_mp3, tmp_in, tmp_out)
    _, stdout, stderr = ssh.exec_command(cmd, timeout=120)
    out_txt = stdout.read().decode('utf-8', 'replace')
    err_txt = stderr.read().decode('utf-8', 'replace')
    if err_txt.strip():
        raise RuntimeError('[%s] 对齐脚本失败: %s' % (meta['id'], err_txt[:400]))
    with sftp.open(tmp_out, 'r') as f:
        res = json.loads(f.read().decode('utf-8'))
    ssh.exec_command('rm -f %s %s %s' % (tmp_mp3, tmp_in, tmp_out))

    json.dump({'mp3Sha': mp3_sha, 'linesSig': lines_sig, 'result': res},
              open(cache_file, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    return res


def build_dist(items_meta, align_results, build_dir):
    dist = os.path.join(build_dir, 'dist')
    if os.path.exists(dist):
        shutil.rmtree(dist)
    os.makedirs(os.path.join(dist, 'audio'), exist_ok=True)
    os.makedirs(os.path.join(dist, 'items'), exist_ok=True)

    summary_items = []
    for meta in items_meta:
        iid = meta['id']
        mp3_path = meta['_localMp3']
        mp3_sha = sha256_bytes(open(mp3_path, 'rb').read())
        audio_hash = mp3_sha[:10]
        audio_name = '%s-%s.mp3' % (iid, audio_hash)
        shutil.copyfile(mp3_path, os.path.join(dist, 'audio', audio_name))
        audio_url = PUBLIC_BASE + '/audio/' + audio_name

        ar = align_results[iid]
        aligned_cues = ar['cues']
        duration = ar['duration']
        lines = meta['lines']
        if len(aligned_cues) != len(lines):
            raise RuntimeError('[%s] 对齐句数不符: %d vs %d' % (iid, len(aligned_cues), len(lines)))

        cues = []
        prev_end = -1.0
        for i, (ln, ac) in enumerate(zip(lines, aligned_cues)):
            st, en = float(ac['start']), float(ac['end'])
            if not (0 <= st < en <= duration + 0.6):
                raise RuntimeError('[%s] cue %d 时间非法: %.2f-%.2f (duration=%.2f)' % (iid, i, st, en, duration))
            if st < prev_end - 1e-6:
                raise RuntimeError('[%s] cue %d 与上一句重叠: %.2f < %.2f' % (iid, i, st, prev_end))
            prev_end = en
            cues.append({
                'idx': i,
                'start': round(st, 2),
                'end': round(en, 2),
                'text': ln['text'],
                'zh': ln.get('zh', ''),
                'tip': ln.get('tip', ''),
                'syllables': ac.get('syllables', 0),
            })

        detail = {
            'id': iid,
            'title': meta['title'],
            'author': meta['author'],
            'category': meta['category'],
            'categoryLabel': meta.get('categoryLabel', ''),
            'level': meta.get('level', ''),
            'summary': meta.get('summary', ''),
            'sourceNote': meta.get('sourceNote', ''),
            'sourcePage': meta.get('sourcePage', ''),
            'audioUrl': audio_url,
            'audioHash': audio_hash,
            'duration': duration,
            'cues': cues,
            'notes': meta.get('notes', []),
            'checks': meta.get('checks', []),
        }
        rev = sha256_bytes(json.dumps(detail, ensure_ascii=False, sort_keys=True).encode('utf-8'))[:12]
        detail['rev'] = rev
        json.dump(detail, open(os.path.join(dist, 'items', iid + '.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, separators=(',', ':'))

        summary_items.append({
            'id': iid,
            'rev': rev,
            'order': meta.get('order', 99),
            'title': meta['title'],
            'author': meta['author'],
            'category': meta['category'],
            'categoryLabel': meta.get('categoryLabel', ''),
            'level': meta.get('level', ''),
            'summary': meta.get('summary', ''),
            'duration': duration,
            'cueCount': len(cues),
            'audioHash': audio_hash,
            'audioUrl': audio_url,
            'firstLine': lines[0]['text'] if lines else '',
        })

    summary_items.sort(key=lambda x: (x['order'], x['id']))
    now_ms = int(time.time() * 1000)
    index = {
        'version': now_ms,
        'updatedAt': datetime.fromtimestamp(now_ms / 1000.0, tz=timezone.utc).strftime('%Y-%m-%d %H:%M UTC'),
        'categories': CATEGORIES,
        'items': summary_items,
    }
    json.dump(index, open(os.path.join(dist, 'index.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=2)

    # 打包 tar.gz
    tar_path = os.path.join(build_dir, 'speech-dist.tar.gz')
    if os.path.exists(tar_path):
        os.remove(tar_path)
    with tarfile.open(tar_path, 'w:gz', compresslevel=6) as tf:
        for fn in ('index.json',):
            tf.add(os.path.join(dist, fn), arcname=fn)
        for sub in ('audio', 'items'):
            for fn in sorted(os.listdir(os.path.join(dist, sub))):
                full = os.path.join(dist, sub, fn)
                tf.add(full, arcname='%s/%s' % (sub, fn))
    return dist, index, tar_path


DIRECT_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def public_get(url, timeout=30):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
    last = None
    for attempt in range(4):
        try:
            with DIRECT_OPENER.open(req, timeout=timeout) as r:
                return r.status, r.read()
        except Exception as e:
            last = e
            time.sleep(1.0 * (attempt + 1))
    raise last


def verify_public(index):
    ts = int(time.time() * 1000)
    status, body = public_get(PUBLIC_BASE + '/index.json?_=%d' % ts)
    assert status == 200, 'public index HTTP %d' % status
    remote_index = json.loads(body.decode('utf-8'))
    assert remote_index.get('version') == index['version'], (
        '公网 index 版本不一致: got %s expect %s' % (remote_index.get('version'), index['version']))

    for it in remote_index['items']:
        s1, _ = public_get(PUBLIC_BASE + '/items/%s.json?v=%s' % (it['id'], it['rev']))
        assert s1 == 200, 'item json 404: ' + it['id']
        req = urllib.request.Request(it['audioUrl'], method='HEAD', headers={'User-Agent': 'Mozilla/5.0'})
        with DIRECT_OPENER.open(req, timeout=30) as r:
            assert r.status == 200, 'audio HEAD fail: ' + it['audioUrl']
    return len(remote_index['items'])


def main():
    args = sys.argv[1:]
    dry_run = '--dry-run' in args
    only = None
    for i, a in enumerate(args):
        if a == '--only' and i + 1 < len(args):
            only = set(args[i + 1].split(','))
    raw_dir = os.environ.get('SPEECH_RAW_DIR', DEFAULT_RAW_DIR)
    build_dir = os.path.join(raw_dir, 'build')
    os.makedirs(build_dir, exist_ok=True)
    os.makedirs(os.path.join(build_dir, 'meta-cache'), exist_ok=True)

    files = sorted(f for f in os.listdir(ITEMS_DIR) if f.endswith('.json'))
    all_meta = []
    for fn in files:
        m = json.load(open(os.path.join(ITEMS_DIR, fn), encoding='utf-8'))
        m['_localMp3'] = ensure_local_mp3(m, raw_dir)
        all_meta.append(m)

    target_meta = [m for m in all_meta if (not only or m['id'] in only)]
    align_results = {}
    for m in all_meta:
        cache_f = os.path.join(build_dir, 'meta-cache', m['id'] + '.json')
        if only and m['id'] not in only:
            if os.path.exists(cache_f):
                align_results[m['id']] = json.load(open(cache_f, encoding='utf-8'))
                continue
        align_results[m['id']] = None

    ssh = None
    sftp = None
    if not dry_run or any(v is None for v in align_results.values()):
        host, user, pwd = load_server_conf()
        ssh = paramiko.SSHClient()
        ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        ssh.connect(host, username=user, password=pwd, timeout=30, banner_timeout=30)
        sftp = ssh.open_sftp()

    for m in target_meta:
        iid = m['id']
        res = align_remote(ssh, sftp, m, m['_localMp3'], raw_dir, force=('--force-align' in args))
        align_results[iid] = res
        cues = res['cues']
        first_t = cues[0]['start'] if cues else 0
        last_t = cues[-1]['end'] if cues else 0
        print('[%s] 时长 %.1fs · 正文窗口 %.2f–%.2f · %d 句 · 起止谷深 %.1f/%.1f dB' % (
            iid, res['duration'], first_t, last_t, len(cues), res.get('startValleyDb', 0), res.get('endValleyDb', 0)))
        spms = [c['spm'] for c in cues]
        print('     音节/分 min/avg/max: %d / %d / %d' % (min(spms), sum(spms)//len(spms), max(spms)))
        json.dump(res, open(os.path.join(build_dir, 'meta-cache', iid + '.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, indent=2)

    missing = [m['id'] for m in all_meta if align_results.get(m['id']) is None]
    if missing:
        raise RuntimeError('缺少以下篇目的对齐结果（首次发布请勿用 --only）: ' + ','.join(missing))

    dist, index, tar_path = build_dist(all_meta, align_results, build_dir)
    print('构建完成: %d 篇，index version=%d，包大小 %.2f MB' % (
        len(index['items']), index['version'], os.path.getsize(tar_path) / 1048576.0))

    if dry_run:
        print('[dry-run] 不上传。产物目录：' + dist)
        if ssh:
            ssh.close()
        return

    sftp.put(tar_path, '/tmp/speech-dist.tar.gz')
    cmd = (
        'mkdir -p %(r)s && cd %(r)s && tar xzf /tmp/speech-dist.tar.gz && chmod -R a+r . && '
        'rm -f /tmp/speech-dist.tar.gz && '
        'curl -s -o /dev/null -w "local-index-http=%%{http_code}\\n" http://127.0.0.1:5011/couple-api/files/speech/index.json'
    ) % {'r': REMOTE_DIR}
    _, stdout, stderr = ssh.exec_command(cmd, timeout=120)
    out = stdout.read().decode('utf-8', 'replace')
    err = stderr.read().decode('utf-8', 'replace')
    print(out.strip())
    if err.strip():
        print('remote stderr:', err.strip()[:300])
    ssh.close()

    n = verify_public(index)
    print('公网校验 PASS：index version 一致，%d 篇详情 JSON 与音频 HEAD 全部 200' % n)


if __name__ == '__main__':
    main()
