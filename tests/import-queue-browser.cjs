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
        page.setDefaultTimeout(20000);
        page.setDefaultNavigationTimeout(60000);
        const shot = async name => {
            if (!process.env.FW_SHOTS) return;
            const dir = process.env.FW_SHOT_DIR || 'build/import';
            await page.screenshot({path: dir + '/' + locale + '-' + name + '.png'});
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
            await page.waitForURL(url => url.searchParams.get('fw_operation') === 'import_selection' &&
                url.searchParams.get('folder_id') === String(ids.nested));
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
        assert.ok(await dialog.locator('.fw-location-toggle').isDisabled(), 'Partial batch must keep its destination');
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
        await fallback.locator('.fw-tree-create').click();
        assert.equal(await fallback.locator('form:has(#fw-name) input[name=folder_id]').inputValue(),'0');
        assert.equal(await fallback.locator('#folder-policy').inputValue(),'');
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
        const home = base + '/wp-admin/admin.php?page=filewarden';
        const choose = async (modal, id) => {
            await modal.locator('.fw-location-toggle').click();
            await modal.locator('[data-folder-id="' + id + '"]').click();
            assert.equal(await modal.locator('[name=folder_id]').inputValue(), String(id));
        };
        const folderPolicy = sub.locator('[name=policy_type]');
        await page.goto(home);
        const center = page.locator('.fw-folder-welcome [data-fw-open-folder]');
        await center.click();
        assert.equal(page.url(),home);
        assert.equal(await sub.locator('.fw-location-text strong').innerText(), fr?'Racine de la bibliothèque':'Library root');
        assert.equal(await folderPolicy.inputValue(),'');
        assert.equal(await folderPolicy.locator('[value=inherit]').count(),0);
        await shot('root-dialog');
        await sub.locator('.fw-location-toggle').press('Enter');
        await shot('root-choices');
        assert.match(await sub.locator('[data-folder-id="'+ids.nested+'"]').getAttribute('aria-label'), /Notices.*Documentation/);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Tab');
        assert.ok(await sub.locator('.fw-location-choices').isHidden());
        assert.ok(await folderPolicy.evaluate(n=>n===document.activeElement));
        await sub.locator('.fw-location-toggle').press('Enter');
        await page.keyboard.press('End');
        await page.keyboard.press('Escape');
        assert.ok(await sub.isVisible());
        assert.ok(await sub.locator('.fw-location-choices').isHidden());
        await page.keyboard.press('Escape');
        assert.ok(await center.evaluate(n=>n===document.activeElement));
        await page.locator('.fw-tree-create').click();
        await input.fill('Test '+stamp);
        await choose(sub,ids.nested);
        assert.equal(await folderPolicy.inputValue(),'inherit');
        assert.equal(await sub.locator('.fw-location-text small').innerText(),'Documentation');
        await choose(sub,0);
        assert.equal(await folderPolicy.inputValue(),'');
        assert.equal(await folderPolicy.evaluate(n=>n.validity.valid),false);
        await choose(sub,ids.public);
        assert.equal(await input.inputValue(),'Test '+stamp);
        assert.equal(await folderPolicy.inputValue(),'inherit');
        assert.match(await sub.locator('.fw-location-note').innerText(),/public/);
        await save.click();
        await page.waitForURL(/fw_operation=folder/);
        assert.equal(new URL(page.url()).searchParams.get('folder_id'),String(ids.public));
        assert.equal(await page.locator('.fw-subfolder-card').filter({hasText:'Test '+stamp}).count(),1);
        await page.locator('.fw-tree-create').click();
        assert.equal(await sub.locator('[name=folder_id]').inputValue(),'0');
        await page.keyboard.press('Escape');
        await create.click();
        assert.equal(await sub.locator('[name=folder_id]').inputValue(),String(ids.public));
        assert.equal(await folderPolicy.inputValue(),'inherit');
        await choose(sub,ids.child);
        assert.equal(await sub.locator('[data-folder-id="0"]').count(),0);
        assert.match(await sub.locator('.fw-location-note').innerText(),/restriction/i);
        await input.fill('Inherited '+stamp);
        await save.click();
        await page.waitForURL(u=>u.searchParams.get('folder_id')===String(ids.child));
        assert.equal(await page.locator('.fw-subfolder-card').filter({hasText:'Inherited '+stamp}).count(),1);
        console.log('PASS root, sidebar, contextual parent switching, explicit policy, keyboard, effective restrictions');
        await page.goto(home);
        await open.click();
        const inbox = dialog.locator('.fw-unfiled-badge').first();
        assert.ok(await inbox.isVisible());
        assert.equal(await dialog.locator('[name=folder_id]').inputValue(),'0');
        assert.equal(await dialog.locator('.fw-location-text strong').innerText(),fr?'Documents à classer':'Documents to classify');
        await shot('classify-mobile');
        await page.setViewportSize({width:1440,height:980});
        await shot('classify');
        await dialog.locator('.fw-location-toggle').click();
        await shot('classify-choices');
        await page.keyboard.press('Escape');
        assert.ok(await dialog.isVisible());
        const doc=file('Classify');
        await picker.setInputFiles(doc);
        await choose(dialog,ids.child);
        assert.equal(await inbox.isVisible(),false);
        assert.equal(await rows.count(),1);
        await choose(dialog,0);
        await submit.click();
        await page.waitForURL(/fw_operation=import_selection/);
        assert.equal(new URL(page.url()).searchParams.get('collection'),'unfiled');
        assert.equal(new URL(page.url()).searchParams.get('folder_id'),'0');
        assert.ok(await page.locator('.fw-content').getByText(doc.name,{exact:true}).count()>0);
        await open.click();
        assert.equal(await dialog.locator('[name=folder_id]').inputValue(),'0');
        await choose(dialog,ids.nested);
        await page.keyboard.press('Escape');
        await open.click();
        assert.ok(await inbox.isVisible());
        assert.equal(await dialog.locator('[name=folder_id]').inputValue(),'0');
        await choose(dialog,ids.nested);
        const routed=file('Redirect');
        await picker.setInputFiles(routed);
        await submit.click();
        await saved();
        assert.equal(new URL(page.url()).searchParams.has('collection'),false);
        assert.equal(count.get(routed.name),1);
        assert.ok(await page.locator('.fw-content').getByText(routed.name,{exact:true}).count()>0);
        await open.click();
        assert.equal(await dialog.locator('[name=folder_id]').inputValue(),String(ids.nested));
        await choose(dialog,0);
        assert.ok(await inbox.isVisible());
        const unfiled=file('To-file');
        await picker.setInputFiles(unfiled);
        await submit.click();
        await page.waitForURL(u=>u.searchParams.get('collection')==='unfiled' && u.searchParams.get('fw_operation')==='import_selection');
        assert.equal(count.get(unfiled.name),1);
        assert.ok(await page.locator('.fw-content').getByText(unfiled.name,{exact:true}).count()>0);
        console.log('PASS unfiled, alternate folder, reset, receipt and selected destination after upload');
        // A user with a valid admin form nonce still needs access to the submitted folder.
        const limited = await browser.newContext({serviceWorkers:'block'});
        await limited.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
        const restrictedPage = await limited.newPage();
        await login(restrictedPage, 'fw_limited');
        await restrictedPage.goto(home);
        const restrictedModal = restrictedPage.locator('.fw-subfolder-dialog');
        await restrictedPage.locator('.fw-tree-create').click();
        await restrictedModal.locator('.fw-location-toggle').click();
        assert.equal(await restrictedModal.locator('[data-folder-id="'+ids.public+'"]').count(),1);
        assert.equal(await restrictedModal.locator('[data-folder-id="'+ids.nested+'"]').count(),0);
        const nonce = await restrictedModal.locator('[name=_wpnonce]').inputValue();
        const fields = {action:'filewarden_admin',fw_dialog:'1',_wpnonce:nonce,policy_type:'inherit'};
        const endpoint = base+'/wp-admin/admin-post.php';
        for (const [id, intent, policy] of [[ids.nested,'0','inherit'],[0,'0','public'],[0,'1','inherit'],[ids.public,'1','public']]) {
            const refused = await restrictedPage.request.post(endpoint,{form:{
                ...fields, operation:'folder', name:'Refused '+stamp, folder_id:String(id), fw_root:intent, policy_type:policy
            }});
            const outcome = await refused.json();
            assert.ok(outcome.error && !outcome.saved && !outcome.feedback);
        }
        const refusedUpload = await restrictedPage.request.post(endpoint,{multipart:{
            ...fields, operation:'add_document',source:'upload',fw_queue:'1',folder_id:String(ids.nested),file:file('Refused')
        }});
        const refusal = await refusedUpload.json();
        assert.ok(refusal.error && !refusal.saved && !refusal.feedback);
        await limited.close();
        await page.goto(folder);
        assert.equal(await page.locator('.fw-subfolder-card').filter({hasText:'Refused '+stamp}).count(),0);
        assert.equal(await page.locator('.fw-content').getByText(file('Refused').name,{exact:true}).count(),0);
        console.log('PASS filtered choices and server refusal of unauthorized parent, invalid root, inheritance and upload');
        assert.deepEqual(errors,[]);
        console.log('PASS retry only failed file / HTTP and unconfirmed results / lost acknowledgement after a real save / no replay');
    } finally {await browser.close();}
})().catch(err=>{console.error(err); process.exitCode=1;});
