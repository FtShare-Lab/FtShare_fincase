const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');

async function checkHero(frame, state) {
  await frame.locator('.hero-pool .hx').first().waitFor({state:'visible'});
  // The iframe rebuilds the avatar wall after its resize debounce.
  await frame.waitForFunction(() => {
    const hive = document.querySelector('.hero-pool .hive');
    return hive && hive.getBoundingClientRect().width <= hive.parentElement.clientWidth + 1;
  });
  const layout = await frame.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('h1 em'));
    const title = range.getBoundingClientRect();
    const wall = document.querySelector('.hero-pool .hive').getBoundingClientRect();
    return {
      width: innerWidth,
      gap: wall.left - title.right,
      aligned: wall.top < title.bottom && title.top < wall.bottom,
      fits: wall.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1
    };
  });
  assert(layout.gap >= 0 && layout.aligned && layout.fits, state + ': ' + JSON.stringify(layout));
  console.log(state, 'title and avatars side by side, viewport', layout.width);
  return layout.width;
}

async function checkSidebar(page, frame) {
  const toggle = page.locator('.directory-toggle');
  const grip = page.locator('.ft-side-resizer');
  const initial = await checkHero(frame, 'Expanded');
  await toggle.click();
  await frame.waitForFunction(w => innerWidth > w, initial);
  await checkHero(frame, 'Collapsed');
  await toggle.click();
  await frame.waitForFunction(w => innerWidth === w, initial);
  const width = Number(await grip.getAttribute('aria-valuenow'));
  // Let the browser hit-test the handle after the sidebar expands.
  const offset = {x:4, y:24};
  await grip.hover({position:offset});
  const box = await grip.boundingBox();
  await page.mouse.down();
  await page.mouse.move(box.x + offset.x + 120, box.y + offset.y, {steps:16});
  await page.mouse.up();
  assert(Number(await grip.getAttribute('aria-valuenow')) >= width + 110, 'Sidebar drag did not widen it');
  await frame.waitForFunction(w => innerWidth < w - 100, initial);
  await checkHero(frame, 'Dragged wider');
}

async function checkSwipe(page, frame) {
  const strip = frame.locator('.pool-strip');
  await strip.scrollIntoViewIfNeeded();
  await strip.locator('.ps-item').nth(1).tap({trial:true});
  const before = await strip.evaluate(el => el.scrollLeft);
  const box = await strip.boundingBox();
  const start = box.x + box.width * 0.82;
  const y = box.y + box.height * 0.36;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:start,y}]});
    for (let i = 1; i <= 10; i++) {
      const x = start - box.width * 0.6 * i / 10;
      await cdp.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x,y}]});
      await delay(20);
    }
    await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await frame.waitForFunction(left => document.querySelector('.pool-strip').scrollLeft > left + 40, before);
    for (const surface of [page, frame]) {
      assert(await surface.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Mobile page overflows horizontally');
    }
    console.log('Touch swipe advanced avatar list by', Math.round(await strip.evaluate(el => el.scrollLeft) - before), 'px');
  } finally {
    await cdp.detach();
  }
}

(async () => {
  const candidate = process.argv[2] === 'candidate';
  const tmp = process.env.RUNNER_TEMP;
  const expected = JSON.parse(fs.readFileSync(path.join(tmp, candidate ? 'kol-board.json' : 'kol-live-receipt.json')));
  const expectedDate = candidate ? expected.meta.date : expected.date;
  const url = 'https://etf.jtxaionline.com/cases/kol-opinion-map/';
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    for (const width of [1470,390]) {
      const mobile = width === 390;
      const page = await browser.newPage({viewport:{width,height:900},colorScheme:'dark',isMobile:mobile,hasTouch:mobile});
      const errors = [];
      page.on('pageerror',e=>errors.push(e.message));
      if (candidate) await page.route(url,route=>route.fulfill({path:path.join(tmp,'kol-candidate.html'),contentType:'text/html; charset=utf-8'}));
      const response = await page.goto(url,{waitUntil:'domcontentloaded'});
      assert.equal(response.status(), 200);
      if (!candidate) assert.equal(response.headers()['x-ftshare-snapshot'], expected.digest, 'Live snapshot differs from publication receipt');
      await page.frameLocator('iframe').locator('#vsList article.vs').first().waitFor();
      const frame = page.frames().find(f=>f.parentFrame()===page.mainFrame());
      const board = await frame.evaluate(()=>window.BOARD);
      if (candidate) assert.deepEqual(board,expected);
      assert.equal(board.meta.date, expectedDate);
      assert.equal(await frame.locator('#vsList article.vs').count(),board.topics.length);
      const datePicker = frame.locator('#m-date-select');
      await datePicker.waitFor({state:'visible'});
      assert.equal(await datePicker.inputValue(), expectedDate, 'Displayed date differs from expected date');
      console.log(candidate ? 'Candidate' : 'Production', mobile ? 'mobile' : 'desktop', 'date', expectedDate);
      if (mobile) await checkSwipe(page, frame);
      else await checkSidebar(page, frame);
      for (const [mode,bg] of [['dark','rgb(9, 23, 31)'],['light','rgb(245, 246, 248)']]) {
        await frame.waitForFunction(([m,c])=>document.documentElement.dataset.theme===m && getComputedStyle(document.body).backgroundColor===c,[mode,bg]);
        if (mode==='dark') await page.locator('[data-ft-theme-toggle]')[mobile?'tap':'click']();
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message?.slice(0,240));process.exitCode=1;});
