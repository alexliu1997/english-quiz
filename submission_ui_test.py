"""Run with Python Playwright and Chromium. Uses only local mock data."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent

def serve(route):
    path = route.request.url.split('?')[0].removeprefix('http://localhost/')
    if '/' in path or not (root / path).is_file():
        route.abort()
    else:
        route.fulfill(path=root / path)

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for case in ['double', 'storage', 'reload', 'account', 'timeout']:
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        page.set_default_timeout(3500)
        page.route('**/*', serve)
        page.on('dialog', lambda dialog: dialog.accept())
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.goto('http://localhost/index.html?mock=1')
        page.fill('#account', 'student01')
        page.fill('#password', '123456')
        page.click('#submit')
        page.wait_for_selector('a[href^="#exam/"]')
        page.evaluate("location.hash='#exam/'+encodeURIComponent('會考')")
        page.wait_for_selector('[data-paper]')
        if case == 'reload':
            page.uncheck('#prefResume')
        if case == 'storage':
            page.evaluate("() => { Storage.prototype.setItem = () => { throw Error('quota') } }")
        page.locator('[data-paper]').first.click()
        page.wait_for_selector('[data-submit]')
        if case == 'storage':
            assert '無法在本機備份' in page.inner_text('body')
        page.evaluate("""caseName => {
          window.ids = [];
          const original = API.call;
          API.call = (action, p) => {
            if (action !== 'submit') return original(action,p);
            ids.push(p.attemptId);
            if (window.ok) return original(action,p);
            const fail = () => Promise.reject(Object.assign(Error('offline'), {code:'NETWORK'}));
            return caseName === 'timeout' ? original(action,p).then(fail) : fail();
          };
        }""", case)
        page.eval_on_selector('[data-submit]', 'b=>{b.click();b.click()}')
        page.click(".qe-confirm .primary")
        page.wait_for_selector('#retrySubmit')
        assert page.evaluate('ids.length') == 1
        assert page.locator('[data-submit]').count() == 0
        if case == 'storage':
            assert '只保留在這個頁面' in page.inner_text('body')
        if case == 'account':
            page.evaluate("""() => {
              localStorage.setItem('quizUser',JSON.stringify({account:'other'}));
              render(); window.dispatchEvent(new Event('online'));
            }""")
            assert page.evaluate('ids.length') == 1
            assert page.locator('#retrySubmit').count() == 0
            page.close()
            print(case, 'PASS')
            continue
        if case == 'reload':
            page.reload()
        else:
            page.evaluate('window.ok=true')
            if case == 'timeout':
                page.evaluate("window.dispatchEvent(new Event('online'))")
            else:
                page.eval_on_selector('#retrySubmit', 'b=>{b.click();b.click()}')
            assert page.evaluate('ids.length===2 && ids[0]===ids[1]')
        page.wait_for_url('**#result')
        page.wait_for_selector('#body')
        assert page.evaluate("API.call('mySubmissions').then(d=>d.submissions.length)") == 1
        if case == 'storage':
            assert '已交卷成功' in page.inner_text('body')
        else:
            page.reload()
            assert '沒有剛交卷' not in page.inner_text('body')
            page.go_back()
            assert page.locator('[data-submit]').count() == 0
        assert not errors, errors
        print(case, 'PASS')
        page.close()
    browser.close()
