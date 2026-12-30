/** Run after document-access-fixture.php on a disposable WordPress site. */
const { chromium, firefox } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { FILEWARDEN_TESTING, FILEWARDEN_URL: base, QA_LANG: locale, FW_TEST_ROOT: root, FW_MEASURE, FW_SHOT_DIR } = process.env;
assert.equal(FILEWARDEN_TESTING, '1');
assert.equal(new URL(base).hostname, '127.0.0.1');
const ids = JSON.parse(fs.readFileSync(root + '/ids.json'));
const folder = id => base + '/wp-admin/admin.php?page=filewarden&folder_id=' + id;
const engine = process.env.FW_BROWSER === 'firefox' ? firefox : chromium;
const fr = locale === 'fr_FR';
const before = FW_MEASURE === 'before';
const login = async (page, user = 'fw_admin') => {
    await page.goto(base + '/wp-login.php');
    await page.request.post(base + '/wp-login.php', {
        form: {log: user, pwd: 'disposable-test-password', testcookie: '1'}, maxRedirects: 0
    });
};
(async () => {
    const browser = await engine.launch();
    try {
        const ctx = await browser.newContext({serviceWorkers: 'block', viewport: {width: 1440, height: 980}});
        await ctx.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        page.setDefaultTimeout(18000);
        page.setDefaultNavigationTimeout(75000);
        await login(page);
        await page.goto(folder(ids.nested));
        const table = page.locator('.filewarden-documents');
        const row = name => table.locator(':scope > tbody > tr').filter({ has: page.locator('.fw-document-details', {hasText: name + '.txt'}) });
        const sample = row('Reglement');
        await sample.waitFor();
        await page.evaluate(() => document.fonts.ready);
        const shots = async label => {
            if (FW_SHOT_DIR) await table.screenshot({path: FW_SHOT_DIR + '/' + locale + '-' + label + '.png'});
        };
        const height = Math.round((await sample.boundingBox()).height);
        const results = {locale, height, access: ids.access};
        console.log(JSON.stringify(results));
        if (FW_SHOT_DIR) fs.writeFileSync(FW_SHOT_DIR + '/' + locale + '-' + FW_MEASURE + '.json', JSON.stringify(results));
        await shots(before ? 'before' : 'after');
        if (before) return;
        // Anonymous, global, subscriber, council, owner, council + editor.
        assert.deepEqual(ids.access, {
            Reglement: [false, true, false, true, true, true],
            Budget: [false, true, false, true, false, true],
            Notice: [false, true, false, true, true, true],
            Contrats: [false, true, false, false, true, true],
            Guide: [true, true, true, true, true, true],
            Annuaire: [false, true, true, true, true, true],
            Archive: [false, true, false, false, true, false]
        });
        const trigger = name => row(name).locator('button.fw-access-trigger');
        const label = async name => (await trigger(name).locator('span:nth-child(2)').innerText()).trim();
        const panel = table.locator(':scope > tbody > .fw-document-access-row');
        const role = fr ? 'rôle' : 'role';
        assert.ok(height < 130, 'Inherited rows should fit the normal library row height');
        assert.equal(await table.locator('thead th').count(), 6);
        assert.equal(await table.locator('tbody tr').count(), 4);
        assert.equal(await label('Reglement'), '3 ' + role + 's');
        assert.equal(await label('Budget'), '1 ' + role);
        assert.equal(await row('Budget').locator('.filewarden-rules').innerText(), 'Conseil Syndical');
        assert.equal(await label('Notice'), '3 ' + role + 's');
        assert.equal(await row('Notice').locator('.fw-access-limit').innerText(), fr ? 'Limité par le dossier' : 'Limited by folder');
        assert.equal(await label('Contrats'), fr ? 'Plusieurs conditions' : 'Multiple conditions');
        assert.equal(await row('Contrats').locator('.filewarden-rules').innerText(), '2 ' + role + 's');
        const mutations = [];
        page.on('request', req => { if (req.method() === 'POST' && req.url().includes('admin-post.php')) mutations.push(1); });
        await trigger('Reglement').press('Enter');
        assert.equal(await trigger('Reglement').getAttribute('aria-controls'), await panel.getAttribute('id'));
        assert.equal(await panel.locator(':scope > td').getAttribute('colspan'), '6');
        assert.equal(await panel.locator('thead th').count(), 4);
        assert.match((await panel.locator('thead').innerText()), /Copropriété/);
        assert.equal(await panel.locator('tbody tr').count(), 3);
        assert.equal(await panel.locator('.fw-role-yes').count(), 3);
        assert.equal(await panel.locator('td[rowspan="3"]').count(), 2);
        assert.equal(await panel.locator('td[rowspan="3"]').last().innerText(), fr ? 'Hérité' : 'Inherited');
        await shots('detail');
        await trigger('Budget').click();
        assert.equal(await panel.count(), 1);
        assert.equal(await trigger('Reglement').getAttribute('aria-expanded'), 'false');
        assert.equal(await panel.locator('.fw-role-yes').count(), 4);
        await trigger('Budget').press('Space');
        assert.equal(await panel.count(), 0);
        await trigger('Contrats').click();
        assert.equal(await panel.locator('tbody tr').count(), 4);
        await panel.locator('[role="region"]').press('Escape');
        assert.equal(await panel.count(), 0);
        assert.ok(await trigger('Contrats').evaluate(el => el === document.activeElement));
        for (const width of [1040, 783, 782, 390, 320, 1440]) {
            await page.setViewportSize({width, height: 900});
            await trigger('Reglement').waitFor();
            await page.waitForFunction(compact => !!document.querySelector('.fw-mobile-access .fw-access-trigger') === compact, width <= 782);
            assert.equal(await sample.locator('button.fw-access-trigger').count(), 1);
            const nameWidth = await sample.locator('th').evaluate(el => el.getBoundingClientRect().width);
            await trigger('Reglement').click();
            assert.ok(await panel.locator('thead th').last().isVisible());
            assert.equal(await panel.locator(':scope > td').getAttribute('colspan'), width <= 782 ? '4' : '6');
            assert.ok(Math.abs((await sample.locator('th').boundingBox()).width - nameWidth) < 2, 'Unstable name width at ' + width);
            const box = await trigger('Reglement').boundingBox();
            const actions = await sample.locator('.fw-row-actions').boundingBox();
            assert.ok(box.x + box.width <= actions.x + 1, 'Access disclosure overlaps actions at ' + width);
            if (width === 390 || width === 320) await shots('mobile-' + width);
            await trigger('Reglement').press('Escape');
        }
        assert.equal(mutations.length, 0);
        await page.goto(folder(ids.public));
        assert.equal(await label('Guide'), 'Public');
        assert.equal(await label('Annuaire'), fr ? 'Connectés' : 'Signed in');
        await trigger('Annuaire').click();
        assert.equal(await panel.locator('.fw-role-yes').count(), 1);
        assert.equal(await label('Archive'), '1 ' + role);
        assert.ok(await row('Archive').locator('.fw-rule-info').isVisible());
        await trigger('Archive').click();
        assert.equal(await panel.locator('.fw-role-yes').count(), 1);
        assert.match(await panel.locator('thead').innerText(), /Règle conservée 1|Retained rule 1/);
        await shots('retained');
        await page.route('**/assets/library.js*', route => route.abort());
        await page.goto(folder(ids.nested));
        const fallback = sample.locator('a.fw-access-trigger');
        assert.match(await fallback.getAttribute('href'), /panel=details/);
        await fallback.click();
        await page.locator('.fw-sheet-section .filewarden-policy').first().waitFor();
        await page.unroute('**/assets/library.js*');
        await ctx.clearCookies();
        await login(page, 'test_fw_owner');
        await page.goto(folder(ids.nested));
        await sample.waitFor();
        assert.equal(await row('Budget').count(), 0);
        assert.equal(await row('Contrats').count(), 1);
        assert.ok(!(await table.innerHTML()).includes('Budget.txt'));
        assert.deepEqual(errors, []);
        console.log('PASS labels, matrix, keyboard, layout, retained rules, fallback, restricted account');
    } finally {
        await browser.close();
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
