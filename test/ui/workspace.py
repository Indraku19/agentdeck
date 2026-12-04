"""Browser regression checks with synthetic HTTP fixtures; never runs providers.
Run Vite on port 5178, then use a Python environment with playwright installed.
"""
import json, os, re, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
repo = Path(__file__).resolve().parents[2]
state = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import { initialState } from './shared/fixtures/defaults.ts'; console.log(JSON.stringify(initialState));"], cwd=repo))
providers = {name: {'provider':name, 'available':False, 'execSupported':False, 'loginSupported':False, 'cli':'http' if 'compat' in name else name, 'version':None} for name in ['antigravity','claude','codex','openai-compat','anthropic-compat']}
runtime = {'connected':False, 'mode':'standby', 'reason':'Synthetic provider unavailable.', 'agyAvailable':False, 'agyVersion':None, 'acpSupported':False, 'printSupported':False, 'cmuxAvailable':False, 'cmuxSocketReachable':False, 'providers':providers, 'maxConcurrency':2, 'activeRuns':[], 'activeChecks':[], 'activeRoomTurns':[], 'scheduler':{'activeProjectIds':[], 'lastTickAt':None, 'lastSummary':None}, 'activeLogin':None, 'usageByAccount':{}, 'liveQuotaByAccount':{}}
fixture = {'schemaVersion':1, 'version':1, 'state':state, 'runtime':runtime}
os.makedirs('/tmp/agentdeck-redesign-artifacts',exist_ok=True)
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True)
 for width,height in [(1440,900),(1024,768),(390,844)]:
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
  errors=[]
  page.on('pageerror',lambda error: errors.append(str(error)))
  page.add_init_script('window.EventSource = class { close() {} };')
  def api(route):
   path=route.request.url.split('/api/')[1]
   if path=='session': route.fulfill(json={})
   elif path=='workspace': route.fulfill(json=fixture)
   elif path.endswith('/room'): route.fulfill(json={'messages':[],'activeRoomTurns':[]})
   elif path.endswith('/checks'): route.fulfill(json={'checks':[]})
   else: route.fulfill(status=404,json={})
  page.route(re.compile(r'^http://127.0.0.1:5178/api/'),api)
  page.goto('http://127.0.0.1:5178/')
  page.wait_for_load_state('networkidle')
  page.get_by_role('textbox',name='Search tasks',exact=True).fill('no-such-synthetic-task')
  page.get_by_role('heading',name='No tasks match your filters').wait_for()
  page.get_by_role('button',name='Clear search and filters',exact=True).click()
  assert page.get_by_role('textbox',name='Search tasks',exact=True).input_value() == ''
  page.get_by_role('button',name=re.compile('^Open AD-')).first.click()
  page.get_by_role('complementary',name=re.compile('^Task AD-')).wait_for()
  assert page.locator('.task-signal').inner_text()
  for tab in ['Conversation','Changes','Context','Overview']:
   page.get_by_role('tab',name=tab,exact=False).click()
   assert page.get_by_role('tabpanel').is_visible()
  page.screenshot(path=f'/tmp/agentdeck-redesign-artifacts/{width}-Task.png')
  page.get_by_role('button',name='Close task',exact=True).click()
  for name in ['Board','Team room','Context','Accounts','Agents','Activity','Settings']:
   if width<=820:
    page.get_by_role('button',name='Open navigation',exact=True).click()
    page.get_by_role('dialog',name='Workspace navigation').get_by_role('button',name=re.compile('^'+re.escape(name)+r'(?: \d+)?$')).click()
    assert page.get_by_role('dialog',name='Workspace navigation').count()==0
   else:
    page.locator('.desktop-navigation').get_by_role('button',name=re.compile('^'+re.escape(name)+r'(?: \d+)?$')).click()
   page.screenshot(path=f'/tmp/agentdeck-redesign-artifacts/{width}-{name.replace(" ","-")}.png')
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width,name,'document overflow')
  if width<=820:
   trigger=page.get_by_role('button',name='Open navigation',exact=True)
   trigger.click()
   page.keyboard.press('Escape')
   assert page.get_by_role('dialog',name='Workspace navigation').count()==0
   assert trigger.evaluate('(e)=>document.activeElement===e')
  assert not errors, errors
  print(f'{width}x{height}: all 7 pages render without document overflow or JS errors')
  page.close()
 browser.close()
