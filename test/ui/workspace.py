"""Synthetic browser regressions. Start Vite on 5178; no providers are contacted."""
import copy
import json
import os
import re
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

REPO = Path(__file__).resolve().parents[2]
STATE = json.loads(subprocess.check_output([
    'node', '--input-type=module', '-e',
    "import { initialState } from './shared/fixtures/defaults.ts'; console.log(JSON.stringify(initialState));"
], cwd=REPO))
PROVIDERS = {
    name: {'provider': name, 'available': False, 'execSupported': False,
           'loginSupported': False, 'cli': 'agy' if name == 'antigravity' else 'http', 'version': None}
    for name in ['antigravity', 'claude', 'codex', 'openai-compat', 'anthropic-compat']
}
RUNTIME = {
    'connected': False, 'mode': 'standby', 'reason': 'Synthetic provider unavailable.',
    'agyAvailable': False, 'agyVersion': None, 'acpSupported': False, 'printSupported': False,
    'cmuxAvailable': False, 'cmuxSocketReachable': False, 'providers': PROVIDERS,
    'maxConcurrency': 2, 'activeRuns': [], 'activeChecks': [], 'activeRoomTurns': [],
    'scheduler': {'activeProjectIds': [], 'lastTickAt': None, 'lastSummary': None},
    'activeLogin': None, 'usageByAccount': {}, 'liveQuotaByAccount': {},
}
ARTIFACTS = Path('/tmp/agentdeck-redesign-artifacts')
ARTIFACTS.mkdir(exist_ok=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    for width, height in [(1440, 900), (1024, 768), (390, 844)]:
        fixture = {'schemaVersion': 1, 'version': 1, 'state': copy.deepcopy(STATE), 'runtime': copy.deepcopy(RUNTIME)}
        fixture['state']['activity'].insert(0, {'id':'synthetic-event', 'title':'Task AD-28 updated', 'detail':'Inspect AD-28', 'time':'2026-01-01T00:00:00Z'})
        offline = False
        allow_concurrency_updates = False
        page = browser.new_page(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        page.set_default_timeout(10000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('window.EventSource = class { close() {} };')

        def api(route):
            path = route.request.url.split('/api/')[1]
            if offline:
                route.fulfill(status=503, json={})
            elif path == 'session':
                route.fulfill(json={})
            elif path == 'workspace':
                route.fulfill(json=fixture)
            elif path.endswith('/room') or '/rooms/' in path:
                route.fulfill(json={'messages': [], 'activeRoomTurns': []})
            elif path.endswith('/checks'):
                route.fulfill(json={'checks': []})
            elif path == 'commands' and allow_concurrency_updates and 'maxConcurrency' in route.request.post_data_json.get('action', {}):
                value = route.request.post_data_json['action']['maxConcurrency']
                fixture['version'] += 1
                fixture['state']['maxConcurrency'] = value
                fixture['runtime']['maxConcurrency'] = value
                route.fulfill(json=fixture)
            elif path == 'commands':
                route.fulfill(status=403, json={'code': 'PERMISSION_DENIED', 'message': 'Synthetic permission denied.'})
            else:
                route.fulfill(status=404, json={})

        page.route(re.compile(r'^http://127.0.0.1:5178/api/'), api)

        def navigate(name):
            if width <= 820:
                page.get_by_role('button', name='Open navigation', exact=True).click()
                scope = page.get_by_role('dialog', name='Workspace navigation')
            else:
                scope = page.locator('.desktop-navigation')
            scope.get_by_role('button', name=re.compile('^' + re.escape(name) + r'(?: \d+)?$')).click()
            assert page.get_by_role('dialog', name='Workspace navigation').count() == 0
            expect(page.locator('#main-content')).to_have_js_property('scrollTop', 0)

        def check_modal(trigger, name):
            trigger.click()
            dialog = page.get_by_role('dialog', name=name, exact=True)
            dialog.wait_for()
            bounds = dialog.bounding_box()
            assert bounds and bounds['x'] >= 0 and bounds['y'] >= 0
            assert bounds['x'] + bounds['width'] <= width + 1
            assert bounds['y'] + bounds['height'] <= height + 1
            for _ in range(4):
                page.keyboard.press('Tab')
                assert dialog.evaluate('(e) => e.contains(document.activeElement)')
            described_by = dialog.get_attribute('aria-describedby')
            if described_by:
                for described_id in described_by.split():
                    assert page.locator('[id="' + described_id + '"]').inner_text()
            page.screenshot(path=str(ARTIFACTS / f'{width}-Modal-{name.split(" · ")[0].replace(" ", "-")}.png'))
            page.keyboard.press('Escape')
            assert dialog.count() == 0
            expect(trigger).to_be_focused()

        page.goto('http://127.0.0.1:5178/')
        page.wait_for_load_state('networkidle')
        page.get_by_role('textbox', name='Search tasks', exact=True).fill('no-such-synthetic-task')
        page.get_by_role('heading', name='No tasks match your filters').wait_for()
        page.get_by_role('button', name='Clear search and filters', exact=True).click()
        assert page.get_by_role('textbox', name='Search tasks', exact=True).input_value() == ''
        opener = page.get_by_role('button', name=re.compile('^Open AD-')).first
        opener.click()
        assert page.locator('.task-signal').inner_text()
        for tab in ['Conversation', 'Changes', 'Context', 'Overview']:
            page.get_by_role('tab', name=tab, exact=False).click()
            assert page.get_by_role('tabpanel').is_visible()
        check_modal(page.get_by_role('button', name='Edit brief', exact=True), 'Edit task brief')
        assert page.locator('.task-panel').is_visible()
        page.screenshot(path=str(ARTIFACTS / f'{width}-Task.png'))
        page.get_by_role('button', name='Close task', exact=True).click()
        expect(opener).to_be_focused()

        for name in ['Board', 'Rooms', 'Context', 'Accounts', 'Agents', 'Activity', 'Settings']:
            navigate(name)
            page.screenshot(path=str(ARTIFACTS / f'{width}-{name.replace(" ", "-")}.png'))
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width, name, 'overflow')
            if name == 'Board':
                check_modal(page.get_by_role('button', name='New task', exact=False).first, 'New task')
                check_modal(page.get_by_role('button', name='Plan work', exact=True), 'Plan work')
                check_modal(page.locator('.board-header button[title="Project settings"]'), 'Project settings · Commerce Platform')
            elif name == 'Rooms':
                check_modal(page.get_by_role('button', name='Delegate', exact=True), 'Ask PM to delegate')
                page.get_by_role('button', name='Show agents', exact=True).click()
                assert page.get_by_role('complementary', name='Agent roster').is_visible()
                page.get_by_role('button', name='Hide agents', exact=True).click()
                assert not page.locator('#room-roster-panel').is_visible()
            elif name == 'Context':
                page.get_by_role('button', name='Edit context', exact=True).click()
                brief = page.get_by_role('textbox', name='Project brief', exact=True)
                brief.fill('Synthetic unsaved brief')
                page.get_by_role('button', name='Save changes', exact=True).click()
                page.get_by_role('alert').filter(has_text='Synthetic permission denied.').wait_for()
                assert brief.input_value() == 'Synthetic unsaved brief'
                page.get_by_role('button', name='Cancel', exact=True).click()
            elif name == 'Accounts':
                assert page.locator('.account-compact').evaluate_all('(items) => items.every(e => e.scrollHeight <= e.clientHeight + 1)')
                check_modal(page.get_by_role('button', name='Add account', exact=True), 'Add account')
                check_modal(page.get_by_role('button', name='Edit Personal', exact=True), 'Edit account · account-a')
            elif name == 'Agents':
                check_modal(page.get_by_role('button', name='Add agent', exact=True), 'Add team agent')
                check_modal(page.get_by_role('button', name='Edit agent', exact=True).first, 'Edit agent · @pm')
            elif name == 'Activity':
                page.get_by_role('button', name='Open AD-28', exact=True).first.click()
                page.get_by_role('complementary', name='Task AD-28', exact=True).wait_for()
                page.get_by_role('button', name='Close task', exact=True).click()
            elif name == 'Settings':
                check_modal(page.get_by_role('button', name='Reset sample data', exact=True), 'Reset workspace')
                check_modal(page.get_by_role('button', name='Shortcuts', exact=True), 'Keyboard shortcuts')
                concurrency = page.get_by_role('combobox', name='Concurrent agent limit', exact=True)
                expect(concurrency).to_have_value('2')
                assert concurrency.locator('option').count() == 16
                allow_concurrency_updates = True
                concurrency.select_option('4')
                expect(concurrency).to_have_value('4')
                page.screenshot(path=str(ARTIFACTS / f'{width}-Concurrency-settings.png'))
                concurrency.select_option('1')
                expect(concurrency).to_have_value('1')
                page.reload()
                navigate('Settings')
                concurrency = page.get_by_role('combobox', name='Concurrent agent limit', exact=True)
                expect(concurrency).to_have_value('1')
                allow_concurrency_updates = False
                concurrency.select_option('8')
                page.get_by_role('alert').filter(has_text='Synthetic permission denied.').wait_for()
                expect(concurrency).to_have_value('1')
                fixture['state']['maxConcurrency'] = 2
                fixture['runtime']['maxConcurrency'] = 2

        check_modal(page.locator(".status-pill"), "Parallel slots & token monitor")

        if width <= 820:
            trigger = page.get_by_role('button', name='Open navigation', exact=True)
            trigger.click()
            page.keyboard.press('Escape')
            assert page.get_by_role('dialog', name='Workspace navigation').count() == 0
            expect(trigger).to_be_focused()
        else:
            page.get_by_role('button', name='Collapse sidebar', exact=True).click()
            switcher = page.locator('.desktop-navigation .project-switcher-trigger')
            switcher.focus()
            page.keyboard.press('ArrowDown')
            option = page.get_by_role('option', name=re.compile('Commerce Platform')).first
            assert option.evaluate('(e) => e.contains(document.activeElement)')
            box = option.bounding_box()
            assert box and box['x'] >= 40
            assert option.evaluate('(e) => { const r=e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); }')
            page.keyboard.press('ArrowDown')
            assert page.get_by_role('option', name=re.compile('Developer Docs')).evaluate('(e) => e === document.activeElement')
            page.keyboard.press('Escape')
            expect(switcher).to_be_focused()
            page.get_by_role('button', name='Expand sidebar', exact=True).click()

        # The project menu disappears when it opens Add project; focus uses a stable fallback.
        if width <= 820:
            return_target = page.get_by_role('button', name='Open navigation', exact=True)
            return_target.click()
            project_scope = page.get_by_role('dialog', name='Workspace navigation')
        else:
            project_scope = page.locator('.desktop-navigation')
            return_target = project_scope.locator('.project-switcher-trigger')
        project_scope.locator('.project-switcher-trigger').click()
        project_scope.get_by_role('button', name='New project', exact=True).click()
        page.get_by_role('dialog', name='Add project', exact=True).wait_for()
        page.keyboard.press('Escape')
        expect(return_target).to_be_focused()

        # Empty-project onboarding and known account/provider failures are visible.
        fixture['state']['tasks'] = []
        fixture['state']['accounts'][0]['authState'] = 'user-confirmed'
        page.reload()
        page.get_by_role('heading', name='Turn a goal into a plan').wait_for()
        assert page.locator('.project-readiness').get_attribute('open') is not None
        page.get_by_role('button', name='Connect a provider', exact=True).click()
        page.get_by_text('Provider unavailable', exact=True).wait_for()
        fixture['state']['accounts'][0]['quotaStatus'] = 'limited'
        page.reload()
        navigate('Accounts')
        page.get_by_text('429 Limited', exact=True).wait_for()

        # Very long titles remain contained and task controls remain reachable.
        fixture['state']['tasks'] = copy.deepcopy(STATE['tasks'])
        fixture['state']['tasks'][0]['title'] = 'LongSyntheticTitle' * 80
        page.reload()
        page.get_by_role('button', name=re.compile('LongSyntheticTitle')).click()
        assert page.locator('.task-panel').evaluate('(e) => e.scrollWidth <= e.clientWidth + 1')
        expect(page.locator('.task-tabs')).to_be_in_viewport()
        page.get_by_role('button', name='Close task', exact=True).click()
        # An uncertain provider still reserves capacity, but must not be labeled Running.
        fixture['runtime']['activeRuns'] = [{'runId':'unknown-run', 'dispatchId':'synthetic', 'taskId':fixture['state']['tasks'][0]['id'], 'projectId':'commerce', 'repo':'app', 'accountId':'personal', 'profileId':'synthetic', 'mode':'agy-print', 'state':'unknown', 'cwd':'/tmp/synthetic', 'startedAt':'2026-01-01T00:00:00Z'}]
        page.reload()
        page.locator('.working-label').filter(has_text='Outcome unknown').wait_for()
        assert '1/2 slots in use' in page.locator('.status-pill').inner_text()
        offline = True
        page.reload()
        page.get_by_role('alert').filter(has_text='Local service offline').wait_for()
        assert not errors, errors
        print(f'{width}x{height}: pages, task tabs, 13 modal flows, focus, setup, errors, and long content passed')
        page.close()
    browser.close()
