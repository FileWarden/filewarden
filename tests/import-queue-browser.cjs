/** Exercise the installed plugin on a disposable loopback WordPress with an empty test folder. */
const { chromium, firefox } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { FILEWARDEN_TESTING, FILEWARDEN_URL: base, QA_LANG: locale, FW_TEST_ROOT: root } = process.env;
assert.equal(FILEWARDEN_TESTING, '1');
assert.equal(new URL(base).hostname, '127.0.0.1');
const ids = JSON.parse(fs.readFileSync(root + '/ids.json'));
const folder = base + '/wp-admin/admin.php?page=filewarden&folder_id=' + ids.nested;
const engine = process.env.FW_BROWSER === 'firefox' ? firefox : chromium;
const fr = locale === 'fr_FR';
const stamp = Date.now();
const file = (label, text = label, ext = 'txt') => ({
    name: label + '-' + stamp + '.' + ext, mimeType: 'text/plain', buffer: Buffer.from(text + ' ' + stamp + '\n')
});
const login = async page => {
    await page.goto(base + '/wp-login.php');
    await page.request.post(base + '/wp-login.php', {
        form: {log: 'fw_admin', pwd: 'disposable-test-password', testcookie: '1'}, maxRedirects: 0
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
        page.setDefaultTimeout(20000);
        page.setDefaultNavigationTimeout(60000);
        const shot = async name => {
            if (!process.env.FW_SHOTS) return;
            await page.screenshot({path: 'build/import/' + locale + '-' + name + '.png'});
        };
        await login(page);
        const dialog = page.locator('.fw-upload-dialog');
        const open = page.locator('[data-fw-open-import]');
        const picker = page.locator('#fw-file');
        const submit = page.locator('[name=filewarden_save]');
        const rows = page.locator('.fw-upload-item');
        const summary = page.locator('.fw-queue-report');
        const source = page.locator('form[data-filewarden-upload]');
        const run = async () => {
            await submit.click();
            await page.waitForFunction(() => !document.querySelector('[data-filewarden-upload]').hasAttribute('aria-busy'));
        };
        const openFolder = async (url = folder) => {
            await page.goto(url);
            await open.click();
            await dialog.waitFor({state: 'visible'});
            assert.equal(page.url(), url);
            assert.equal(await dialog.locator('[name=folder_id]').inputValue(), String(ids.nested));
            assert.equal(await page.locator('dialog[open]').count(), 1);
            assert.equal(await page.locator('#fw-import-title').textContent(), fr ? 'Ajouter des documents' : 'Add documents');
        };
        const saved = async () => {
            await page.waitForURL(/fw_operation=import_selection/);
            await page.waitForLoadState('domcontentloaded');
            assert.equal(new URL(page.url()).searchParams.get('folder_id'), String(ids.nested));
            assert.equal(await dialog.isVisible(), false);
            assert.equal(await page.locator('.fw-notice-success').count() > 0 ||
                await page.getByText(fr ? 'Import terminé' : 'Import complete', {exact: true}).count() > 0, true);
        };
        const count = new Map();
        page.on('request', r => {
            if (r.method() !== 'POST' || !r.url().endsWith('/admin-post.php')) return;
            const key = r.postDataBuffer()?.toString('utf8', 0, 9000).match(/filename="([^"]+)"/)?.[1];
            if (key) count.set(key, 1 + (count.get(key) || 0));
        });
        await openFolder();
        await shot('opening');
        await page.keyboard.press('Escape');
        await dialog.waitFor({state: 'hidden'});
        assert.ok(await open.evaluate(n => n === document.activeElement));
        await open.click();
        await page.locator('[name=source][value=import]').check();
        await page.locator('#fw-media-picker').click();
        await page.locator('.media-modal').first().waitFor({state:'visible'});
        await page.locator('.media-modal-close').first().click();
        await dialog.waitFor({state: 'visible'});
        await page.locator('[name=source][value=upload]').check();
        const a = file('Maintenance'), b = file('Notice');
        await picker.setInputFiles([a,b]);
        await rows.first().locator('summary').click();
        const desc = rows.first().locator('textarea');
        await desc.fill('é'.repeat(401));
        assert.equal(await desc.evaluate(n => n.validity.valid), false);
        await desc.fill('Notice de test');
        assert.equal(await rows.first().locator('output').textContent(), '14 / 400');
        await rows.first().locator('summary').click();
        await rows.first().locator('.fw-queue-remove').click();
        assert.equal(await picker.evaluate(n => n.files.length), 1);
        await page.locator('.fw-queue-undo button').click();
        assert.equal(await desc.inputValue(), 'Notice de test');
        assert.equal(await picker.evaluate(n => n.files.length), 2);
        await page.waitForFunction(() => [...document.querySelectorAll('.fw-queue-icon')].every(n => n.complete && n.naturalWidth));
        await shot('selected');
        await submit.click();
        await saved();
        for (const f of [a,b]) {
            assert.equal(count.get(f.name), 1);
            assert.ok(await page.locator('.fw-content').getByText(f.name, {exact: true}).count() > 0);
        }
        console.log('PASS dialog / keyboard / media return / undo / per-file descriptions / folder refresh');
        await openFolder();
        const good=file('Entretien');
        const big=file('Long-' + 'notice'.repeat(10));
        big.buffer=Buffer.alloc(1100000, 66);
        const empty={...file('Empty'), buffer:Buffer.alloc(0)};
        await page.locator('.fw-dropzone').evaluate((node, names) => {
            const dt = new DataTransfer();
            names.forEach(name => dt.items.add(new File([name],name,{type:'text/plain'})));
            node.dispatchEvent(new DragEvent('drop',{dataTransfer:dt, bubbles:true,cancelable:true}));
        }, [good.name, empty.name]);
        assert.equal(await rows.count(),2);
        await picker.setInputFiles([good, big, empty, file('Wrong-format', 'Document', 'pdf')]);
        await run();
        assert.deepEqual(await rows.evaluateAll(rr=>rr.map(r=>r.dataset.state)),['saved','failed','failed','failed']);
        assert.match(await rows.nth(1).textContent(), /1 (MB|Mo)/);
        assert.match(await rows.nth(2).textContent(), /Empty file|Fichier vide/);
        assert.match(await rows.nth(3).textContent(), /format/i);
        assert.match(await summary.textContent(), /1 (of|sur) 4/);
        assert.equal(await dialog.isVisible(), true);
        assert.equal(await page.locator('.fw-notice-error').count(),0);
        assert.ok(await submit.isDisabled());
        assert.ok(await rows.first().locator('.fw-queue-remove').isHidden());
        await shot('errors');
        await page.setViewportSize({width:390,height:844});
        await summary.evaluate(n=>n.scrollIntoView({block:'start'}));
        await shot('mobile');
        assert.ok(await dialog.evaluate(d=>[d,d.querySelector('.fw-task'),...d.querySelectorAll('.fw-upload-item')].every(n=>n.scrollWidth<=n.clientWidth+1)));
        page.once('dialog',d=>d.dismiss());
        await dialog.locator('.fw-modal-close').click();
        assert.ok(await dialog.isVisible());
        page.once('dialog',d=>d.accept());
        await Promise.all([page.waitForEvent('domcontentloaded'),dialog.locator('.fw-modal-close').click()]);
        assert.equal(count.get(good.name),1);
        assert.ok(await page.locator('.fw-content').getByText(good.name,{exact:true}).count()>0);
        console.log('PASS mixed import / real file limit / empty / invalid PDF / mobile / refresh after partial');
        await page.setViewportSize({width:1440,height:980});
        await openFolder();
        await picker.setInputFiles(a);
        await run();
        assert.equal(await rows.first().getAttribute('data-state'),'duplicate');
        await page.locator('.fw-duplicate-review button').click();
        await saved();
        assert.equal(count.get(a.name),3);
        await page.goto(folder+'&tab=add');
        await picker.setInputFiles(file('Maintenance','Different'));
        await run();
        assert.match(await rows.locator('.fw-queue-problem').textContent(), /Ce nom de fichier|This filename/);
        assert.ok(await source.isVisible());
        console.log('PASS exact duplicate / explicit copy / same name conflict / standalone page');
        await openFolder();
        const retry=file('Retry'), already=file('Once');
        await page.route('**/admin-post.php',async r=>{
            const raw=r.request().postDataBuffer().toString();
            if (raw.includes(retry.name) && count.get(retry.name)===1) {
                await r.fulfill({json:{code:'busy',error:'private-path'}});
            } else await r.fallback();
        });
        await picker.setInputFiles([already,retry]);
        await run();
        assert.equal((await rows.nth(1).textContent()).includes('private-path'),false);
        await rows.nth(1).locator('.fw-queue-problem button').click();
        await saved();
        assert.equal(count.get(already.name),1);
        assert.equal(count.get(retry.name),2);
        await page.unroute('**/admin-post.php');
        await openFolder();
        const cases = [
            [r=>r.fulfill({status:403}), /refus/i],
            [r=>r.fulfill({status:413}), /server|serveur/i],
            [r=>r.fulfill({status:500,body:'private-path'}), /confirm/i],
            [r=>r.fulfill({contentType:'text/html',body:'private-path'}), /confirm/i],
            [r=>r.fulfill({json:{saved:true,error:'private-path'}}), /confirm/i],
            [r=>r.fulfill({status:302, headers:{location:folder+'&result=success'}}), /confirm/i],
            [r=>r.fulfill({json:{code:'database',error:'private-path'}}), /base|recorded|enregistrement/i],
            [r=>r.fulfill({json:{duplicate:{name:'A',url:'https://example.invalid/',location:'some',proof:'a'}}}), /confirm/i],
            [async r=>{const reply=await r.fetch(); assert.equal((await reply.json()).saved,true); await r.abort();}, /interrompue|interrupted/i]
        ];
        let i=0;
        await page.route('**/admin-post.php',async r=>{await cases[i++][0](r);});
        const list=cases.map((_,idx)=>file('Case'+idx));
        await picker.setInputFiles(list);
        await run();
        assert.equal(i,cases.length);
        for (const [idx,[,msg]] of cases.entries()) {
            assert.match(await rows.nth(idx).textContent(),msg);
            assert.equal(await rows.nth(idx).locator('.fw-queue-problem button').count(),0);
        }
        assert.equal((await summary.textContent()).includes('private-path'),false);
        assert.equal((await rows.allTextContents()).join('').includes('private-path'),false);
        assert.ok(await dialog.isVisible());
        assert.equal(count.get(list.at(-1).name),1);
        assert.ok(await submit.isDisabled());
        assert.equal(await rows.last().locator('a').getAttribute('target'),'_blank');
        await page.unroute('**/admin-post.php');
        page.once('dialog',d=>d.accept());
        await Promise.all([page.waitForEvent('domcontentloaded'),page.keyboard.press('Escape')]);
        assert.ok(await page.locator('.fw-content').getByText(list.at(-1).name,{exact:true}).count()>0);
        // Use the real WordPress picker, including its own focus handling.
        await openFolder();
        await page.locator('[name=source][value=import]').check();
        await page.locator('#fw-media-picker').click();
        await page.locator('.media-modal #menu-item-browse').click();
        await page.locator('.media-modal .attachment[data-id="' + ids[locale] + '"]').first().click();
        await page.locator('.media-modal .media-button-select').first().click();
        await dialog.waitFor({state:'visible'});
        assert.equal(await page.locator('#fw-media-id').inputValue(),String(ids[locale]));
        assert.equal(await rows.count(),1);
        await submit.click();
        await saved();
        assert.ok(await page.locator('.fw-content').getByText('FileWarden-' + locale + '.txt',{exact:true}).count()>0);
        console.log('PASS real WordPress Media Library selection and import');

        // A missing or expired nonce must not produce either a new file or a success notice.
        await openFolder();
        const blocked = file('No-nonce');
        await picker.setInputFiles(blocked);
        await source.locator('[name=_wpnonce]').evaluate(n=>{n.value='';});
        await run();
        assert.match(await rows.textContent(), /refus/i);
        assert.equal(await dialog.isVisible(),true);
        page.once('dialog',d=>d.accept());
        await dialog.locator('.fw-modal-close').click();
        await page.goto(folder);
        assert.equal(await page.locator('.fw-content').getByText(blocked.name,{exact:true}).count(),0);
        const plain = await browser.newContext({storageState:await ctx.storageState(),javaScriptEnabled:false,serviceWorkers:'block'});
        await plain.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
        const fallback = await plain.newPage();
        await fallback.goto(folder);
        await fallback.locator('[data-fw-open-import]').click();
        await fallback.waitForURL(/tab=add/);
        assert.ok(await fallback.locator('form[data-filewarden-upload]').isVisible());
        await fallback.goto(folder);
        await fallback.locator('[data-fw-open-subfolder]').click();
        await fallback.waitForURL(/tab=folder/);
        assert.equal(await fallback.locator('#folder-parent').inputValue(),String(ids.nested));
        assert.equal(await fallback.locator('#folder-policy').inputValue(),'inherit');
        await plain.close();
        console.log('PASS missing nonce refused / no-JS standalone link');
        await page.goto(folder);
        const create = page.locator('[data-fw-open-subfolder]');
        const restricted = page.locator('.fw-folder-access');
        await restricted.locator('summary').click();
        assert.equal(await restricted.locator('thead th').first().innerText(), fr ? 'Rôle WordPress' : 'WordPress role');
        assert.equal(await restricted.locator('td .fw-role-yes').count(),1);
        assert.equal(await restricted.locator('td').last().innerText(),fr ? 'Hérité' : 'Inherited');
        await restricted.locator('summary').click();
        const sub = page.locator('.fw-subfolder-dialog');
        const input = sub.locator('#fw-name');
        const save = sub.locator('[type=submit]');
        const problem = sub.locator('[role=alert]');
        const title = 'Subfolder ' + locale + ' ' + stamp;
        await create.click();
        assert.equal(await sub.locator('h2').innerText(), fr ? 'Créer un sous-dossier' : 'Create subfolder');
        assert.equal(await sub.locator('#fw-subfolder-parent strong').innerText(), 'Notices');
        assert.equal(await sub.locator('.fw-modal-close').count(), 1);
        assert.ok(await input.evaluate(n => n === document.activeElement));
        assert.equal(await dialog.isVisible(), false);
        await input.fill(title);
        await shot('subfolder');
        await sub.locator('#subfolder-policy').selectOption('roles');
        assert.ok(await sub.locator('.fw-role-options').isVisible());
        await page.setViewportSize({width:375,height:720});
        assert.ok(await sub.evaluate(d=>[d,d.querySelector('.fw-task')].every(n=>n.scrollWidth<=n.clientWidth+1)));
        await shot('subfolder-mobile');
        await save.click();
        await problem.waitFor({state:'visible'});
        assert.match(await problem.innerText(),fr ? /un rôle/ : /one role/);
        assert.equal(await input.inputValue(),title);
        await sub.locator('.fw-role-options [value=administrator]').check();
        await sub.locator('[name=_wpnonce]').evaluate(n=>n.value='');
        await save.click();
        await page.waitForFunction(()=>!document.querySelector('.fw-subfolder-dialog form').hasAttribute('aria-busy'));
        assert.match(await problem.innerText(),/session/);
        assert.equal(await input.inputValue(),title);
        page.once('dialog',d=>d.accept());
        await sub.locator('.submit [data-fw-cancel-subfolder]').click();
        await page.goto(folder);
        const card = page.locator('.fw-subfolder-card').filter({hasText:title});
        assert.equal(await card.count(),0);
        await create.click();
        await input.fill(title);
        await sub.locator('#subfolder-policy').selectOption('roles');
        await sub.locator('.fw-role-options [value=administrator]').check();
        let attempts=0;
        await page.route('**/admin-post.php',async route=>{
            attempts++;
            const response=await route.fetch();
            assert.equal((await response.json()).saved,true);
            await route.abort();
        });
        await save.click();
        await problem.waitFor({state:'visible'});
        assert.match(await problem.innerText(),/confirm/i);
        assert.ok(await save.isDisabled());
        await page.unroute('**/admin-post.php');
        page.once('dialog',d=>d.accept());
        await Promise.all([page.waitForEvent('domcontentloaded'),page.keyboard.press('Escape')]);
        assert.equal(await card.count(),1);
        assert.equal(attempts,1);
        assert.equal(new URL(page.url()).searchParams.has('result'),false);
        console.log('PASS subfolder modal, mobile, role validation, nonce rejection, no-JS fallback and lost acknowledgement without replay');
        assert.deepEqual(errors,[]);
        console.log('PASS retry only failed file / HTTP and unconfirmed results / lost acknowledgement after a real save / no replay');
    } finally {await browser.close();}
})().catch(err=>{console.error(err); process.exitCode=1;});
