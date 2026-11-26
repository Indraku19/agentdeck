"""Record exact local reference commits without executing reference application code."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPOS = ['mqnoy/orca-antigravity-flow', 'stablyai/orca', 'manaflow-ai/cmux', 'herdrdev/herdr', 'shyim/agm']
records = []
for repo in REPOS:
    folder = ROOT / '.research/references' / repo.replace('/', '--')
    commit = subprocess.check_output(['git', '-C', str(folder), 'rev-parse', 'HEAD'], text=True).strip()
    dirty = subprocess.check_output(['git', '-C', str(folder), 'status', '--porcelain'], text=True).strip()
    records.append({'repository': 'https://github.com/' + repo, 'commit': commit, 'localPath': str(folder.relative_to(ROOT)), 'modified': bool(dirty), 'licenseFilePresent': (folder / 'LICENSE').exists()})
(ROOT / 'docs/research/references.json').write_text(json.dumps({'auditedOn': '2026-11-26', 'cloneMode': 'depth=1; no reference dependencies installed', 'repositories': records}, indent=2) + '\n')
