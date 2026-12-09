"""Founder-facing English flow checks with synthetic data, including a legacy id preference."""
import json
import re
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

REPO = Path(__file__).resolve().parents[2]
STATE = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import {initialState} from './shared/fixtures/defaults.ts'; import {studioFor} from './shared/domain/studio.ts'; const state=structuredClone(initialState);state.studio=studioFor(state);state.studio.settings.language='id';console.log(JSON.stringify(state));"], cwd=REPO))
RUNTIME = {'connected': False, 'mode': 'standby', 'reason': 'Synthetic fixture.', 'agyAvailable': False, 'agyVersion': None, 'acpSupported': False, 'printSupported': False, 'cmuxAvailable': False, 'cmuxSocketReachable': False, 'providers': {}, 'maxConcurrency': 2, 'activeRuns': [], 'activeChecks': [], 'activeRoomTurns': [], 'scheduler': {'activeProjectIds': [], 'lastTickAt': None, 'lastSummary': None}, 'activeLogin': None, 'usageByAccount': {}, 'liveQuotaByAccount': {}}
ARTIFACTS = Path('/tmp/agentdeck-skills-english-artifacts')
ARTIFACTS.mkdir(exist_ok=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    for width, height in [(1440, 900), (390, 844)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('window.EventSource = class { close() {} };')
        fixture = {'schemaVersion': 1, 'version': 1, 'state': STATE, 'runtime': RUNTIME}
        def api(route):
            path = route.request.url.split('/api/')[1]
            if path == 'session': route.fulfill(json={})
            elif path == 'workspace': route.fulfill(json=fixture)
            elif path.endswith('/workflow'): route.fulfill(json={'projectId': 'commerce', 'pendingPlans': [], 'events': [], 'operations': [], 'checkpoints': []})
            elif path.endswith('/room') or '/rooms/' in path: route.fulfill(json={'messages': [], 'activeRoomTurns': []})
            else: route.fulfill(status=404, json={})
        page.route(re.compile(r'^http://127.0.0.1:5178/api/'), api)
        def visit(view):
            page.goto('http://127.0.0.1:5178/#/projects/commerce/studio/' + view)
            page.wait_for_load_state('networkidle')
            expect(page.locator('html')).to_have_attribute('lang', 'en')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), view

        visit('today')
        expect(page.get_by_text('Your team at a glance', exact=True)).to_be_visible()
        page.screenshot(path=str(ARTIFACTS / f'{width}-today.png'))
        visit('approvals')
        expect(page.get_by_role('heading', name='Data approvals', exact=True)).to_be_visible()
        expect(page.get_by_text('No data changes need your approval', exact=True)).to_be_visible()
        visit('results')
        expect(page.get_by_role('heading', name='All results', exact=True)).to_be_visible()
        visit('workflow')
        expect(page.get_by_role('heading', name='Work progress', exact=True)).to_be_visible()
        page.screenshot(path=str(ARTIFACTS / f'{width}-work-progress.png'))
        visit('project-context')
        expect(page.get_by_role('heading', name='Project knowledge', exact=True)).to_be_visible()
        page.screenshot(path=str(ARTIFACTS / f'{width}-knowledge.png'))
        visit('board')
        modes = page.get_by_role('combobox', name='Project workflow mode')
        expect(modes).to_have_value('Plan & approve')
        assert modes.locator('option').all_text_contents() == ['Manual', 'Approve plans first', 'Automatic']
        expect(page.get_by_text('Review the plan before tasks are created. Start the work when you are ready.', exact=True)).to_be_visible()
        page.get_by_role('button', name='New task', exact=False).first.click()
        dialog = page.get_by_role('dialog', name='New task', exact=True)
        kind = dialog.get_by_role('combobox', name='Type of work')
        assert kind.locator('option').all_text_contents() == ['Code & project files', 'Documents & deliverables']
        kind.select_option('artifact')
        expect(kind).to_have_value('artifact')
        page.keyboard.press('Escape')
        visit('studio-settings')
        assert page.get_by_role('combobox', name='Language', exact=True).count() == 0
        assert 'Bahasa Indonesia' not in page.locator('main').inner_text()
        page.goto('http://127.0.0.1:5178/#/workspace/Settings')
        page.wait_for_load_state('networkidle')
        expect(page.get_by_role('combobox', name='Simultaneous jobs', exact=True)).to_be_visible()
        expect(page.get_by_text('Manage your AI team, follow its work, and review the results in one local workspace.', exact=True)).to_be_visible()
        assert not errors, errors
        page.close()
        print(f'{width}px: English UI, knowledge, approvals, results, work progress, work modes and task types passed')
    browser.close()
