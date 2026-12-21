import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    'publisher', Path(__file__).parents[1] / 'publish-opinion-snapshot.py')
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)

MERGE = 'a' * 40
HEAD = 'b' * 40
BLOB = 'c' * 40
FILE = str(publisher.FILE)


class PublicationOriginTest(unittest.TestCase):
    def setUp(self):
        self.pr = {
            'number': 123, 'merge_commit_sha': MERGE, 'merged_at': '2026-12-19T01:43:07Z',
            'base': {'ref': 'test', 'repo': {'full_name': publisher.REPO}},
            'head': {'sha': HEAD, 'repo': {'full_name': 'gigaflw/FtShare_fincase'}},
            'user': {'login': 'gigaflw'}
        }
        self.runs = {
            'id': 1, 'head_sha': HEAD, 'event': 'pull_request',
            'head_repository': self.pr['head']['repo'],
            'conclusion': 'success', 'updated_at': '2026-12-19T01:42:00Z'
        }
        self.files = [{'filename': FILE, 'status': 'modified'}]
        self.entry = f'100644 blob {BLOB}\t{FILE}'
        self.blob = {'type': 'file', 'sha': BLOB}
        self.jobs = [{'name': name, 'conclusion': 'success'} for name in ('etf', 'source-boundary')]

    def api(self, path):
        if path.endswith('/pulls'):
            return [self.pr]
        if '/files?' in path:
            return self.files
        if path.startswith('/contents/'):
            return self.blob
        if '/workflows/ci.yml/runs?' in path:
            return {'workflow_runs': [self.runs]}
        if path == '/actions/runs/1/jobs':
            return {'jobs': self.jobs}
        self.fail(path)

    def git(self, *args):
        return {'diff': FILE, 'ls-tree': self.entry, 'rev-parse': BLOB}[args[1]]

    def check(self):
        return publisher.check_publication_origin(MERGE, self.api, self.git)

    def test_approved_opinion_pr_passes(self):
        self.assertEqual(self.check()['number'], 123)

    def test_wrong_author_and_branch_are_rejected(self):
        self.pr['user']['login'] = 'other'
        with self.assertRaises(ValueError):
            self.check()
        self.pr['user']['login'] = 'gigaflw'
        self.pr['base']['ref'] = 'main'
        with self.assertRaises(ValueError):
            self.check()

    def test_modified_merge_blob_or_extra_file_is_rejected(self):
        self.blob['sha'] = 'd' * 40
        with self.assertRaises(ValueError):
            self.check()
        self.blob['sha'] = BLOB
        self.files.append({'filename': 'other.js', 'status': 'modified'})
        with self.assertRaises(ValueError):
            self.check()

    def test_only_regular_snapshot_files_are_accepted(self):
        self.entry = f'120000 blob {BLOB}\t{FILE}'
        with self.assertRaises(ValueError):
            self.check()

    def test_require_exact_head_and_premerge_ci(self):
        self.runs['head_sha'] = MERGE
        with self.assertRaises(ValueError):
            self.check()
        self.runs['head_sha'] = HEAD
        self.runs['updated_at'] = '2026-12-19T01:44:00Z'
        with self.assertRaises(ValueError):
            self.check()
        self.runs['updated_at'] = '2026-12-19T01:42:00Z'
        self.jobs[0]['conclusion'] = 'skipped'
        with self.assertRaises(ValueError):
            self.check()
