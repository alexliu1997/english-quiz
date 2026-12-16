from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    for width in [320, 390, 768, 1280]:
        page = browser.new_page(viewport={"width": width, "height": 640})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_content('<main id="exam"></main>')
        page.add_style_tag(path=root / "exam.css")
        for script in ["view-utils.js", "exam.js"]:
            page.add_script_tag(path=root / script)
        page.evaluate("""() => {
          const canvas = document.createElement('canvas');
          canvas.width = 1600;
          canvas.height = 1300;
          window.count = 0;
          window.options = {
            questions: [{type:'single',id:'a',stem:'Test',image:canvas.toDataURL(),options:['A','B','C','D']}],
            onSubmit: () => window.count++
          };
          window.cleanup = QuizExam.mount(document.querySelector('main'), options);
        }""")
        foot = page.locator('.qe-foot')
        assert foot.evaluate('el => getComputedStyle(el).position === "fixed"') == (width <= 768)
        if width <= 768:
            page.evaluate("scrollTo(0,document.body.scrollHeight)")
            assert page.locator('.qe-main').bounding_box()['y'] + page.locator('.qe-main').bounding_box()['height'] <= foot.bounding_box()['y']
            assert foot.evaluate('e => e.scrollWidth <= e.clientWidth')
        page.locator('[data-zoom]').press('Enter')
        assert page.locator('.qz-lightbox-x').bounding_box()['height'] >= 44
        page.locator('.qz-lightbox-img').click()
        assert page.locator('.qz-lightbox-img').bounding_box()['width'] == 1600
        assert page.locator('.qz-lightbox').evaluate('e=>{e.scrollTo(120,150);return e.scrollLeft>0 && e.scrollTop>0}')
        page.keyboard.press('Escape')
        for action in ['Escape','backdrop','button']:
            page.click('[data-submit]')
            if action == 'Escape':
                page.keyboard.press('Escape')
            elif action == 'backdrop':
                page.mouse.click(2, 2)
            else:
                page.get_by_text('再檢查一下').click()
            assert page.locator('dialog').count() == 0 and page.evaluate('count') == 0
        page.click('[data-submit]')
        page.get_by_text('確定交卷').click()
        assert page.evaluate('count') == 1
        page.evaluate("""() => {
            cleanup();
            QuizExam.mount(document.querySelector('main'), {...options,timer:{enabled:true,minutes:1/60}});
        }""")
        page.click('[data-submit]')
        page.wait_for_function('count === 2', timeout=3000)
        assert page.locator('dialog').count() == 0
        assert not errors, errors
        print(width, 'PASS')
        page.close()
    browser.close()
