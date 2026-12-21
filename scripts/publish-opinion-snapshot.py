"""Validate and publish the single community snapshot accepted by a merged PR."""
import calendar
import datetime as dt
import hashlib
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ORIGIN = 'https://etf.jtxaionline.com'
PAGE = ORIGIN + '/cases/kol-opinion-map/'
API = ORIGIN + '/api/community/kol-publication'
FILE = Path('cases/kol-opinion-map/frontend/board-data.js')
REPO = 'FTShare-Lab/FtShare_fincase'
AUTHOR = 'gigaflw'
SOURCES = {REPO.casefold(), 'gigaflw/ftshare_fincase'}
SHA = re.compile(r'[0-9a-f]{40}')
TMP = Path(os.environ.get('RUNNER_TEMP', '/tmp'))
FRAME = re.compile(r'srcdoc="([^"]+)"')
SLOT = re.compile(r'<script>window\.BOARD=(.*?);</script>', re.S)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fetch(url, data=None, headers=None):
    req = Request(url, data=data, headers={'User-Agent':'FtShare-Opinion-Publisher/1.0 (+https://github.com/FTShare-Lab/FtShare_fincase)', **(headers or {})})
    with urlopen(req, timeout=35) as response:
        return response.read()


def cmd(*args):
    return subprocess.check_output(args, text=True).strip()


def validate(board):
    today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=8)).date()
    date = dt.date.fromisoformat(board['meta']['date'])
    require(date.isoformat() == board['meta']['date'] and date <= today, 'Invalid snapshot date')
    for key in ('topics','kpis','pool','split','heat','hourly'):
        require(isinstance(board[key],list) and board[key], 'Missing '+key)
    for topic in board['topics']:
        require(topic['name'] and all(type(topic[k]) is int and topic[k]>=0 for k in ('bull','bear','other','claims')), 'Invalid topic counts')
    require({t['name'] for t in board['topics']} == {t['name'] for t in board['split']}, 'Topic coverage mismatch')

    def inspect(value, field=''):
        if isinstance(value,dict):
            for k,v in value.items():
                require('"' not in k, 'Invalid key')
                inspect(k)
                inspect(v,k)
        elif isinstance(value,list):
            for v in value:
                inspect(v)
        elif isinstance(value,str):
            require(not re.search(r'<[!/?a-zA-Z]|&(?:#|lt;|quot;)',value,re.I),'Unsupported markup in snapshot')
            if field in ('n','label','tone','dir','name','t','tag'):
                require('"' not in value,'Invalid label')
            if field in ('a','f','face') and value:
                require(re.fullmatch(r'data:image/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+',value),'Invalid avatar')
            if field in ('link','l') and value:
                u=urlsplit(value)
                require(u.scheme=='https' and u.hostname in ('www.douyin.com','douyin.com','v.douyin.com','live.douyin.com') and not u.username and '"' not in value,'Invalid profile link')
    inspect(board)
    stamp = board['meta']['updated_at']
    require(re.fullmatch(r'\d\d-\d\d \d\d:\d\d',stamp),'Invalid update time')
    possibles = [dt.datetime.strptime(f'{year}-{stamp}', '%Y-%m-%d %H:%M')
                 for year in range(date.year-1,date.year+2)
                 if not stamp.startswith('02-29') or calendar.isleap(year)]
    updated = min(possibles,key=lambda t:abs((t.date()-date).days))
    board['meta']['dates']=[date.isoformat()]
    return updated.isoformat(timespec='minutes')


def github(path):
    return json.loads(cmd('gh', 'api', f'repos/{REPO}{path}'))


def check_publication_origin(sha, api=github, git=cmd):
    require(SHA.fullmatch(sha), 'Invalid publication commit')
    changed = git('git', 'diff', '--name-only', sha+'^1', sha).splitlines()
    require(changed == [str(FILE)], 'Only a single opinion snapshot may be published')
    pulls = api(f'/commits/{sha}/pulls')
    pr = next((p for p in pulls if p.get('merge_commit_sha') == sha and p.get('merged_at')), None)
    require(pr and pr['base']['repo']['full_name'].casefold() == REPO.casefold()
            and pr['base']['ref'] == 'test', 'Expected a merged PR targeting official test')
    source = (pr['head'].get('repo') or {}).get('full_name', '').casefold()
    head = pr['head']['sha']
    require(pr['user']['login'] == AUTHOR and source in SOURCES and SHA.fullmatch(head),
            'Unauthorised opinion snapshot source')
    files = api(f"/pulls/{pr['number']}/files?per_page=2")
    require(len(files) == 1 and files[0]['filename'] == str(FILE) and
            files[0]['status'] in ('added', 'modified'), 'Unexpected files in the PR')
    entry = git('git', 'ls-tree', sha, '--', str(FILE))
    require(entry.startswith('100644 blob '), 'Snapshot must be a regular non-executable file')
    merge_blob = git('git', 'rev-parse', f'{sha}:{FILE}')
    reviewed_blob = api(f'/contents/{FILE}?ref={head}')
    require(reviewed_blob['type'] == 'file' and reviewed_blob['sha'] == merge_blob,
            'Merged snapshot differs from the reviewed PR')
    runs = api(f'/actions/workflows/ci.yml/runs?event=pull_request&head_sha={head}')['workflow_runs']
    for run in runs:
        if (run.get('head_sha') != head or run.get('event') != 'pull_request' or
            (run.get('head_repository') or {}).get('full_name', '').casefold() != source or
            run.get('conclusion') != 'success' or not run.get('updated_at') or
            run['updated_at'] > pr['merged_at']):
            continue
        jobs = api(f"/actions/runs/{run['id']}/jobs")['jobs']
        passed = {job['name'] for job in jobs if job.get('conclusion') == 'success'}
        if {'etf', 'source-boundary'} <= passed:
            return pr
    raise ValueError('Required CI has not passed for the reviewed PR head')


def prepare():
    sha = cmd('git','rev-parse','HEAD')
    pr = check_publication_origin(sha)
    raw = cmd('git','show',f'{sha}:{FILE}')
    require(raw==FILE.read_text().strip(), 'Checkout differs from merged snapshot')
    match = re.fullmatch(r'window\.BOARD\s*=\s*(\{.*\})\s*;?',raw,re.S)
    require(match,'Invalid snapshot format')
    board=json.loads(match[1])
    updated=validate(board)
    body=json.dumps(board,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
    require(len(body)<=16*1024*1024, 'Oversized snapshot')
    (TMP/'kol-board.json').write_bytes(body)
    (TMP/'kol-meta.json').write_text(json.dumps({'x-merge-sha':sha,'x-pr':str(pr['number']),
            'x-merged-at':pr['merged_at'],'x-snapshot-updated':updated}))
    cmd('node', 'scripts/build-case-library.mjs', '--opinion-candidate', str(TMP/'kol-board.json'), str(TMP/'kol-candidate.html'))
    print('Validated PR',pr['number'],board['meta']['date'],len(board['topics']),'topics')


def verify_page(url, receipt):
    doc = fetch(url).decode()
    live = json.loads(SLOT.search(html.unescape(FRAME.search(doc)[1]))[1])
    actual = json.dumps(live, ensure_ascii=False, separators=(',', ':')).encode()
    require(live['meta']['date'] == receipt['date'], 'Production page returned the wrong data date')
    require(hashlib.sha256(actual).hexdigest() == receipt['digest'], 'Production page differs from cloud receipt')


def publish():
    body=(TMP/'kol-board.json').read_bytes()
    meta=json.loads((TMP/'kol-meta.json').read_text())
    digest=hashlib.sha256(body).hexdigest()
    for attempt in range(3):
        try:
            date=json.loads(body)['meta']['date']
            requested=(date,meta['x-snapshot-updated'],meta['x-merged-at'],int(meta['x-pr']))
            current=json.loads(fetch(API))
            if current and current['sha']==meta['x-merge-sha']:
                result=current
                print('Merged snapshot already live, no write')
            else:
                require(not current or (current['date'],current['updated'],current['merged'],current['pr'])<requested,
                        'Current production is newer or conflicts with the candidate')
                result=json.loads(fetch(API,body,{**meta,'Content-Type':'application/json',
                                       'Authorization':'Bearer '+os.environ['KOL_PUBLISH_KEY']}))
            require(result['sha']==meta['x-merge-sha'] and result['digest']==digest,
                    'Stored publication differs from the reviewed snapshot')
            verify_page(PAGE, result)
            previous = json.loads(fetch(API + '?before=' + result['date']))
            require(previous and previous['date'] < result['date'], 'Previous published data day is missing')
            verify_page(PAGE + '?date=' + previous['date'], previous)
            (TMP/'kol-live-receipt.json').write_text(json.dumps({
                'date': result['date'], 'digest': result['digest'],
                'previous': {'date': previous['date'], 'digest': previous['digest']}
            }))
            print('Previous data day verified:', previous['date'])
            print('Production verified:',result['date'],'PR',result['pr'],result['published'])
            return
        except Exception:
            if attempt==2: raise
            time.sleep(10*(attempt+1))


if __name__=='__main__':
    {'prepare':prepare,'publish':publish}[sys.argv[1]]()
