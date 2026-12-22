"""Run with Python Playwright and Chromium. Full student and teacher flow on local mock data:
keyboard answering, in-place updates, result filter, dark mode, reduced motion, print, no sideways scroll."""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent


def serve(route):
    path = route.request.url.split('?')[0].removeprefix('http://localhost/')
    if (root / path).is_file():
        route.fulfill(path=root / path)
    else:
        route.abort()


def run(case):
    width, height, dark, calm = case
    shots = root / '.shots'
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=width < 1000,
                                      color_scheme='dark' if dark else 'light',
                                      reduced_motion='reduce' if calm else 'no-preference')
        page = context.new_page()
        page.set_default_timeout(5000)
        page.route('**/*', serve)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))

        def check(name):
            page.wait_for_timeout(700)
            over = page.evaluate('document.documentElement.scrollWidth - innerWidth')
            assert over <= 0, f'{name} 橫向超出 {over}px'
            if shots.is_dir():
                page.screenshot(path=shots / f'{width}{"-dark" if dark else ""}-{name}.png')

        def login(account):
            page.fill('#account', account)
            page.fill('#password', '123456')
            page.press('#password', 'Enter')  # Enter 就能登入

        page.goto('http://localhost/index.html?mock=1&mockReset=1')
        page.goto('http://localhost/index.html?mock=1')
        assert page.evaluate('document.documentElement.dataset.theme') == ('dark' if dark else 'light')
        page.click('#submit')
        assert '請輸入帳號和密碼' in page.inner_text('#msg')
        check('login')
        login('student01')
        page.wait_for_selector('.subject')
        assert page.title().startswith('首頁')
        check('home')
        page.click('.subject')
        page.wait_for_selector('[data-paper]')
        page.click('[data-for=count][data-step="5"]')
        assert page.input_value('#count') == '10'
        page.fill('#count', '999')
        page.press('#count', 'Tab')
        assert page.input_value('#count') == '100'
        check('exam')
        page.click('[data-paper]')
        page.wait_for_selector('[data-single]')
        check('take')

        # 鍵盤作答：選答案不整頁重畫（同一顆按鈕還在、焦點不跑）
        page.evaluate("window.kept = document.querySelector('[data-single=\"1\"]')")
        page.keyboard.press('b')
        assert page.evaluate("kept.isConnected && kept.getAttribute('aria-pressed') === 'true'")
        page.keyboard.press('m')
        assert page.locator('.qe-num.marked').count() == 1
        page.focus('[data-next]')
        page.keyboard.press('Enter')
        assert page.evaluate("document.activeElement.hasAttribute('data-next')")
        page.keyboard.press('3')
        page.keyboard.press('ArrowRight')
        page.fill('[data-fill]', 'mad b')  # 打字時快捷鍵不能搶
        page.press('[data-fill]', 'ArrowLeft')
        assert page.input_value('[data-fill]') == 'mad b'
        assert page.inner_text('[data-count]') == '已答 3 / 5'
        page.click('[data-next]')
        page.select_option('[data-match="0"]', '2')
        assert page.inner_text('[data-count]') == '已答 3 / 5'
        check('match')
        page.click('[data-font-btn]')
        divider = page.locator('[data-divider]')
        if divider.count():
            divider.focus()
            page.keyboard.press('ArrowRight')
            assert divider.get_attribute('aria-valuenow') != '50'
        # 換頁鈕要在畫面內
        box = page.locator('[data-next]').bounding_box()
        assert box['y'] + box['height'] <= height
        # 重新整理後首頁顯示做到一半，續做答案還在
        page.evaluate("location.hash = '#exam/' + encodeURIComponent('會考')")
        page.wait_for_selector('.paper-going')
        assert page.inner_text('[data-paper]') == '繼續'
        page.click('[data-paper]')
        page.wait_for_selector('[data-count]')
        assert page.inner_text('[data-count]') == '已答 3 / 5'
        page.click('[data-submit]')
        check('confirm')
        page.click('.qe-confirm [data-goto="4"]')
        assert page.locator('dialog').count() == 0
        assert page.locator('.qe-num.current').first.text_content() == '5'
        page.keyboard.press('b')
        page.click('[data-submit]')
        page.click('.qe-confirm .primary')
        page.wait_for_selector('.qr-num')
        page.wait_for_timeout(1500)
        assert page.inner_text('.qr-num') == '4'
        check('result')
        total = page.locator('.qr-q:visible').count()
        page.click('[data-filter=wrong]')
        wrong = page.locator('.qr-q:visible').count()
        assert (total, wrong) == (5, 2)
        assert page.locator('.qr-passage:visible').count() == 0
        page.click('.qr-dot[data-goto="1"]')
        assert page.locator('.qr-q:visible').count() == 5
        page.wait_for_timeout(700)
        check('result-q')
        page.click('a[href="#records"] >> nth=0')
        page.wait_for_selector('.score-pill')
        check('records')

        # 深淺色切換並記住
        page.click('[data-theme-toggle]')
        want = 'light' if dark else 'dark'
        page.wait_for_function(f"document.documentElement.dataset.theme === '{want}'")
        page.reload()
        assert page.evaluate('document.documentElement.dataset.theme') == want
        page.wait_for_selector('.score-pill')
        page.click('[data-theme-toggle]')
        page.wait_for_timeout(600)
        page.click('#logout')
        page.wait_for_selector('#account')

        # 老師
        page.goto('http://localhost/teacher.html?mock=1')
        login('teacher01')
        page.wait_for_selector('.students')
        page.click('[data-exam="多益"]')
        page.wait_for_selector('.toast.ok')
        check('t-students')
        page.click('[data-reset]')
        page.get_by_text('取消', exact=True).click()
        assert page.locator('.notice').count() == 0
        page.click('[data-reset]')
        page.click('.qe-confirm .primary')
        page.wait_for_selector('.notice strong')
        page.click('a[href="#records"]')
        page.wait_for_selector('.score-pill')
        check('t-records')
        page.click('.list-item a')
        page.wait_for_selector('#print:not([disabled])')
        page.evaluate("window.print = () => { window.printedAs = document.title; }")
        page.click('#print')
        page.wait_for_function('window.printedAs')
        assert page.evaluate('printedAs').startswith('王小明 會考 20')
        check('t-record')
        if shots.is_dir():
            page.pdf(path=shots / f'{width}.pdf', prefer_css_page_size=True)
        page.click('a[href="#review"]')
        page.wait_for_selector('#reviewBody .qr-q')
        page.keyboard.press('ArrowRight')
        assert '第 2 題' in page.inner_text('#reviewBody')
        page.select_option('#student', 'student01')
        page.wait_for_selector('.school-editor select')
        page.select_option('.school-editor select', '1')
        page.click('#saveSchool')
        page.wait_for_function("document.querySelector('#feedback').textContent.includes('已儲存')")
        check('t-review')
        assert not errors, errors
        browser.close()
    return f'{width}x{height}{" dark" if dark else ""}{" reduced-motion" if calm else ""} PASS'


if __name__ == '__main__':
    cases = [(320, 640, False, False), (390, 844, True, False), (768, 1024, False, True),
             (1024, 768, True, False), (1280, 800, False, False), (1280, 640, True, True)]
    with ProcessPoolExecutor(3) as pool:
        for line in pool.map(run, cases):
            print(line)
