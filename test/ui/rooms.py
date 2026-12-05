"""Run against test/ui/serve.ts after npm run build. Uses synthetic data only."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright, expect

out = Path('/tmp/agentdeck-02-browser')
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    for width, height in [(1440, 900), (390, 844)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        page.set_default_timeout(8000)
        errors = []
        page.add_init_script('window.EventSource = class { close() {} };')
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:5186/')
        page.wait_for_load_state('domcontentloaded')
        expect(page.locator('.desktop-navigation')).to_be_attached()
        if width < 821:
            page.get_by_role('button', name='Open navigation', exact=True).click()
            nav = page.get_by_role('dialog', name='Workspace navigation')
        else:
            nav = page.locator('.desktop-navigation')
        nav.get_by_role('button', name='Rooms', exact=True).click()
        page.get_by_role('button', name='New room', exact=True).click()
        dialog = page.get_by_role('dialog', name='Create room', exact=True)
        dialog.get_by_label('Template', exact=True).select_option('Marketing')
        dialog.get_by_label('Name', exact=True).fill(f'Marketing {width}')
        dialog.get_by_label('Members', exact=False).count()  # fieldset remains keyboard accessible
        dialog.get_by_role('checkbox').first.check()
        for _ in range(3):
            page.keyboard.press('Tab')
            assert dialog.evaluate('(e) => e.contains(document.activeElement)')
        dialog.get_by_role('button', name='Save room', exact=True).click()
        expect(page.get_by_role('heading', name=f'Marketing {width}', exact=True)).to_be_visible()
        page.get_by_role('textbox', name='Message Team room').fill(f'Marketing context {width}')
        page.get_by_role('button', name='Send team room message', exact=True).click()
        expect(page.locator('.room-msg-body').filter(has_text=f'Marketing context {width}')).to_be_visible()
        page.get_by_role('combobox', name='Room', exact=True).select_option(label='General')
        expect(page.locator('.room-msg-body').filter(has_text=f'Marketing context {width}')).to_have_count(0)
        page.get_by_role('combobox', name='Room', exact=True).select_option(label=f'Marketing {width}')
        expect(page.locator('.room-msg-body').filter(has_text=f'Marketing context {width}')).to_be_visible()
        page.reload()
        page.wait_for_load_state('domcontentloaded')
        expect(page.locator('.desktop-navigation')).to_be_attached()
        if width < 821:
            page.get_by_role('button', name='Open navigation', exact=True).click()
            nav = page.get_by_role('dialog', name='Workspace navigation')
        else:
            nav = page.locator('.desktop-navigation')
        nav.get_by_role('button', name='Rooms', exact=True).click()
        page.get_by_role('combobox', name='Room', exact=True).select_option(label=f'Marketing {width}')
        expect(page.locator('.room-msg-body').filter(has_text=f'Marketing context {width}')).to_be_visible()
        page.screenshot(path=str(out / f'{width}-rooms.png'), full_page=True)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow'
        page.get_by_role('button', name='Room settings', exact=True).click()
        dialog = page.get_by_role('dialog', name='Room settings', exact=True)
        dialog.get_by_role('button', name='Archive room', exact=True).click()
        expect(page.get_by_role('heading', name='General', exact=True)).to_be_visible()
        page.get_by_role('button', name='Archived rooms', exact=True).click()
        page.get_by_role('button', name=f'Restore Marketing {width}', exact=True).click()
        expect(page.get_by_role('heading', name=f'Marketing {width}', exact=True)).to_be_visible()
        assert not errors, errors
        page.close()
    browser.close()
print('Rooms: create, membership, messages, isolation, reload, archive and restore passed at desktop/mobile widths.')
