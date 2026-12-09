"""Agent identity UI regressions. Vite on 5178; synthetic responses only, no providers."""
import copy
import json
import re
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

REPO = Path(__file__).resolve().parents[2]
STATE = json.loads(subprocess.check_output([
    'node', '--input-type=module', '-e',
    "import { initialState } from './shared/fixtures/defaults.ts'; console.log(JSON.stringify(initialState));"
], cwd=REPO))
ARTIFACTS = Path('/tmp/agentdeck-identity-artifacts')
ARTIFACTS.mkdir(exist_ok=True)
RUNTIME = {
    'connected': False, 'mode': 'standby', 'reason': 'Synthetic unavailable providers.',
    'agyAvailable': False, 'agyVersion': None, 'acpSupported': False, 'printSupported': False,
    'cmuxAvailable': False, 'cmuxSocketReachable': False, 'providers': {}, 'maxConcurrency': 2,
    'activeRuns': [], 'activeChecks': [], 'activeRoomTurns': [],
    'scheduler': {'activeProjectIds': [], 'lastTickAt': None, 'lastSummary': None},
    'activeLogin': None, 'usageByAccount': {}, 'liveQuotaByAccount': {},
}

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    for width, height in [(1440, 900), (390, 844)]:
        state = copy.deepcopy(STATE)
        state['accounts'][0]['authState'] = 'user-confirmed'
        state['agents'][0].update(jobRole='Team Lead', tags=['planning', 'delivery'],
                                  specialty='Preserved focus', systemPrompt='Preserved instructions\nLine two',
                                  model='synthetic-model', active=False)
        fixture = {'schemaVersion': 1, 'version': 1, 'state': state, 'runtime': RUNTIME}
        commands, model_requests, errors = [], [], []
        fail_save = False
        page = browser.new_page(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('window.EventSource = class { close() {} };')

        def api(route):
            path = route.request.url.split('/api/')[1]
            if path == 'session':
                route.fulfill(json={})
            elif path == 'workspace':
                route.fulfill(json=fixture)
            elif path.endswith('/models'):
                model_requests.append(path)
                route.fulfill(json={'models': [{'id': 'synthetic-model', 'label': 'Synthetic'}]})
            elif path == 'commands':
                action = route.request.post_data_json['action']
                commands.append(action)
                if fail_save:
                    route.fulfill(status=403, json={'code': 'PERMISSION_DENIED', 'message': 'Synthetic permission denied.'})
                else:
                    fixture['version'] += 1
                    if action['type'] == 'agent.update':
                        agent = next(a for a in state['agents'] if a['id'] == action['agentId'])
                        agent.update({k: v for k, v in action.items() if k not in ['type', 'agentId']})
                    route.fulfill(json=fixture)
            else:
                route.fulfill(status=404, json={})

        page.route(re.compile(r'^http://127.0.0.1:5178/api/'), api)

        def open_directory():
            page.goto('http://127.0.0.1:5178/#/workspace/Agent%20presets')
            # Hash navigation may reuse the document; reload to read the changed fixture.
            page.reload()
            page.wait_for_load_state('networkidle')
            page.get_by_role('heading', name='Agents', exact=True).wait_for()

        def add_agent():
            page.get_by_role('button', name='Add agent', exact=True).click()
            return page.get_by_role('dialog', name='Add agent', exact=True)

        open_directory()
        dialog = add_agent()
        expect(dialog.get_by_role('textbox', name='Name', exact=True)).to_be_focused()
        assert dialog.get_by_role('textbox').count() == 1
        assert dialog.get_by_role('combobox').count() == 2
        assert not model_requests
        dialog.get_by_label('Name', exact=True).fill('QA Engineer')
        expect(dialog.locator('code')).to_have_text('@qa-engineer')
        expect(dialog.get_by_role('combobox', name='Account', exact=True)).to_have_value('personal')
        assert dialog.get_by_role('combobox', name='Account', exact=True).locator('option[value="work"]').is_disabled()
        dialog.get_by_role('combobox', name='Role', exact=True).select_option('reviewer')
        expect(dialog.locator('#agent-role-hint')).to_contain_text('Reviews another agent')
        page.screenshot(path=str(ARTIFACTS / f'{width}-add-agent.png'))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

        # The simple path only needs a name when the defaults fit.
        dialog.get_by_role('button', name='Add agent', exact=True).click()
        expect(dialog).not_to_be_visible()
        simple_create = commands[-1]
        assert simple_create['handle'] == 'qa-engineer' and simple_create['model'] is None
        assert simple_create['accountId'] == 'personal'
        assert 'specialty' not in simple_create and 'systemPrompt' not in simple_create
        assert not model_requests
        dialog = add_agent()
        dialog.get_by_label('Name', exact=True).fill('QA Engineer')
        dialog.get_by_role('combobox', name='Role', exact=True).select_option('reviewer')

        # Keyboard disclosure; custom handle overrides automatic naming and validates collisions.
        edit_handle = dialog.get_by_role('button', name='Edit handle')
        edit_handle.focus()
        page.keyboard.press('Enter')
        handle = dialog.get_by_label('Mention handle', exact=True)
        expect(handle).to_be_focused()
        handle.fill('pm')
        expect(dialog.get_by_role('button', name='Add agent', exact=True)).to_be_disabled()
        expect(dialog.get_by_role('alert')).to_contain_text('already in use')
        handle.fill('all')
        expect(dialog.get_by_role('alert')).to_contain_text('reserved')
        handle.fill('@quality')
        dialog.get_by_role('button', name='Done', exact=True).click()
        dialog.get_by_label('Name', exact=True).fill('Quality Engineer')
        expect(dialog.locator('code')).to_have_text('@quality')

        summary = dialog.locator('summary')
        summary.focus()
        page.keyboard.press('Enter')
        dialog.get_by_label('Focus (optional)', exact=True).fill('Accessibility and UI tests')
        dialog.get_by_label('Custom instructions (optional)', exact=True).fill('Review keyboard navigation.')
        dialog.get_by_role('combobox', name='Model', exact=True).select_option('synthetic-model')
        dialog.get_by_label('Job title (optional)', exact=True).fill('Quality specialist')
        dialog.get_by_label('Tags (optional)', exact=True).fill('quality, testing')
        summary.click()
        expect(dialog.get_by_label('Focus (optional)', exact=True)).not_to_be_visible()
        fail_save = True
        dialog.get_by_role('button', name='Add agent', exact=True).click()
        expect(dialog.get_by_role('alert')).to_contain_text('Synthetic permission denied.')
        expect(dialog.get_by_label('Name', exact=True)).to_have_value('Quality Engineer')
        summary.click()
        expect(dialog.get_by_label('Focus (optional)', exact=True)).to_have_value('Accessibility and UI tests')
        fail_save = False
        dialog.get_by_role('button', name='Add agent', exact=True).click()
        expect(dialog).not_to_be_visible()
        create = commands[-1]
        assert create['handle'] == 'quality' and create['role'] == 'reviewer'
        assert create['specialty'] == 'Accessibility and UI tests'
        assert create['model'] == 'synthetic-model' and create['tags'] == ['quality', 'testing']
        assert create['systemPrompt'] == 'Review keyboard navigation.'

        # Closing/reopening restores automatic generation and resets disclosure/drafts.
        state['agents'].append(dict(state['agents'][1], id='qa-engineer', handle='qa-engineer'))
        open_directory()
        dialog = add_agent()
        dialog.get_by_label('Name', exact=True).fill('QA Engineer')
        expect(dialog.locator('code')).to_have_text('@qa-engineer-2')
        expect(dialog.get_by_label('Focus (optional)', exact=True)).not_to_be_visible()
        page.keyboard.press('Escape')
        expect(page.get_by_role('button', name='Add agent', exact=True)).to_be_focused()

        # Editing only the name leaves the original handle and all hidden values intact.
        before = copy.deepcopy(state['agents'][0])
        page.get_by_role('button', name='Edit agent', exact=True).first.click()
        dialog = page.get_by_role('dialog', name='Edit agent · @pm', exact=True)
        dialog.get_by_label('Name', exact=True).fill('Delivery Coordinator')
        expect(dialog.locator('code')).to_have_text('@pm')
        page.screenshot(path=str(ARTIFACTS / f'{width}-edit-agent.png'))
        dialog.get_by_role('button', name='Save agent', exact=True).click()
        expect(dialog).not_to_be_visible()
        update = commands[-1]
        assert update['handle'] == before['handle']
        for key in ['specialty', 'systemPrompt', 'model', 'active', 'color', 'role', 'accountId']:
            assert update[key] == before[key], (key, update)
        assert 'jobRole' not in update and 'tags' not in update
        assert state['agents'][0]['jobRole'] == before['jobRole']
        assert state['agents'][0]['tags'] == before['tags']

        # Existing unconfirmed account stays editable; new agents require a confirmed choice.
        state['accounts'][0]['authState'] = 'unverified'
        open_directory()
        page.get_by_role('button', name='Edit agent', exact=True).first.click()
        dialog = page.get_by_role('dialog', name='Edit agent · @pm', exact=True)
        expect(dialog.get_by_role('button', name='Save agent')).to_be_enabled()
        expect(dialog.locator('#agent-account-hint')).to_contain_text('Confirm this account')
        page.keyboard.press('Escape')
        dialog = add_agent()
        dialog.get_by_label('Name', exact=True).fill('New agent')
        expect(dialog.get_by_role('button', name='Add agent', exact=True)).to_be_disabled()
        expect(dialog.get_by_role('combobox', name='Account', exact=True)).to_have_value('')
        dialog.get_by_role('button', name='Manage accounts').click()
        page.get_by_role('heading', name='Accounts', exact=True).wait_for()

        # A genuinely empty account list also provides an actionable path.
        state['accounts'].clear()
        open_directory()
        dialog = add_agent()
        expect(dialog.get_by_role('button', name='Add agent', exact=True)).to_be_disabled()
        expect(dialog.get_by_role('button', name='Manage accounts')).to_be_visible()
        assert not errors, errors
        page.close()
        print(f'{width}px: identity, keyboard, advanced drafts, payloads, preservation, and account blockers passed')
    browser.close()
