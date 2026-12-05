"""Synthetic repository-free project, artifact task and export browser checks."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

out = Path('/tmp/agentdeck-02-browser')
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    for width, height in [(1440, 900), (390, 844)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        page.set_default_timeout(8000)
        page.add_init_script('window.EventSource = class { close() {} };')
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:5186/')
        expect(page.locator('.desktop-navigation')).to_be_attached()
        def picker():
            if width < 821:
                page.get_by_role('button', name='Open navigation', exact=True).click()
                return page.get_by_role('dialog', name='Workspace navigation')
            return page.locator('.desktop-navigation')
        nav = picker()
        nav.locator('button[title="Commerce Platform · Switch project"]').click()
        page.get_by_role('option', name='Artifact demo', exact=False).click()
        if width < 821:
            page.keyboard.press('Escape')
        page.get_by_role('button', name='Open AA-1', exact=False).click()
        page.get_by_role('tab', name='Artifacts', exact=True).click()
        expect(page.get_by_role('heading', name='Artifact versions')).to_be_visible()
        with page.expect_download() as download:
            page.get_by_role('link', name='launch-brief.md', exact=True).click()
        assert download.value.suggested_filename == 'launch-brief.md'
        assert Path(download.value.path()).read_text() == '# Launch brief\nSynthetic browser export.\n'
        page.screenshot(path=str(out / f'{width}-artifacts.png'), full_page=True)
        page.get_by_role('button', name='Close task', exact=True).click()
        page.get_by_role('button', name='New task', exact=False).first.click()
        dialog = page.get_by_role('dialog', name='New task', exact=True)
        expect(dialog.get_by_role('combobox', name='Work kind', exact=True)).to_have_value('artifact')
        dialog.get_by_role('textbox', name='Task title', exact=True).fill(f'Business copy {width}')
        dialog.get_by_role('combobox', name='Artifact author', exact=True).select_option('backend')
        dialog.get_by_role('button', name='Create task', exact=True).click()
        expect(page.get_by_role('heading', name=f'Business copy {width}', exact=True, level=2)).to_be_visible()
        page.get_by_role('tab', name='Artifacts', exact=True).click()
        expect(page.get_by_text('The author must create real output files', exact=False)).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'overflow'
        page.get_by_role('button', name='Close task', exact=True).click()
        nav = picker()
        nav.locator('button[title="Artifact demo · Switch project"]').click()
        page.get_by_role('button', name='New project', exact=True).click()
        dialog = page.get_by_role('dialog', name='Add project', exact=True)
        dialog.get_by_role('textbox', name='Project name', exact=True).fill(f'Business {width}')
        dialog.get_by_role('textbox', name='Project brief', exact=True).fill('A repository-free business workspace.')
        dialog.get_by_role('checkbox', name='No repositories', exact=False).check()
        dialog.get_by_role('button', name='Create project', exact=True).click()
        expect(dialog).to_have_count(0)
        expect(page.get_by_role('heading', name=f'Business {width}', exact=True)).to_be_visible()
        assert not errors, errors
        page.close()
    browser.close()
print('Artifacts: repository-free task creation, version display and real file export passed on desktop/mobile.')
