/* A server-confirmed result belongs to one original file. Never replay a batch. */
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    const messages = window.filewardenQueue;
    if (!messages) return;

    const uncertain = new Set(['unconfirmed', 'network', 'database', 'audit']);
    const retryable = new Set(['storage', 'busy', 'directory', 'encryption', 'https', 'migration',
        'inspection', 'partial', 'temporary', 'comparison', 'transaction', 'invalid', 'description']);
    const number = new Intl.NumberFormat(messages.locale, { maximumFractionDigits: 2 });
    const size = bytes => {
        if (bytes >= 1048576) return number.format(bytes / 1048576) + ' ' + messages.megabytes;
        if (bytes >= 1024) return number.format(bytes / 1024) + ' ' + messages.kilobytes;
        return number.format(bytes) + ' ' + messages.bytes;
    };
    const pair = (text, first, second) => text.replace('%1$s', first).replace('%2$s', second);
    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text) node.textContent = text;
        return node;
    };
    const button = (text, handler, cls = 'button') => {
        const node = el('button', cls, text);
        node.type = 'button';
        node.addEventListener('click', handler);
        return node;
    };
    const link = (text, href) => {
        const url = new URL(href, location.href);
        if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) throw new Error();
        const node = el('a', '', text);
        node.href = url.href;
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
        return node;
    };

    // No success from a redirect, an HTML login page, or unrecognized JSON.
    async function request(endpoint, data) {
        let response;
        try {
            response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', mode: 'same-origin',
                redirect: 'manual', body: data, cache: 'no-store' });
        } catch {
            return { code: 'network' };
        }
        if ([401, 403].includes(response.status)) return { code: 'forbidden' };
        if (response.status === 413) return { code: 'request_size' };
        if (response.status !== 200 || response.redirected || response.url !== endpoint ||
            response.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
            return { code: 'unconfirmed' };
        }
        const result = await response.json();
        if (typeof result?.code === 'string' && Object.hasOwn(messages.problems, result.code)) {
            return { code: result.code };
        }
        if (result?.duplicate && !result.error && !result.saved) return { duplicate: result.duplicate };
        if (result?.saved === true && Object.keys(result).length === 1) return { saved: true };
        if (result?.saved === true && Object.keys(result).length === 2 &&
            typeof result.feedback === 'string' && /^[a-zA-Z0-9]{10}$/.test(result.feedback)) return result;
        return { code: 'unconfirmed' };
    }

    document.querySelectorAll('form[data-filewarden-upload]').forEach(form => {
        const input = form.querySelector('input[type=file]');
        const zone = form.querySelector('.fw-dropzone');
        const list = form.querySelector('.fw-upload-selection');
        const submit = form.querySelector('[name=filewarden_save]');
        if (!input || !zone || !list || !submit) return;
        const dialog = form.closest('.fw-upload-dialog');
        const destination = dialog?.querySelector('.fw-location-toggle');
        // Keep one verified destination for a partial batch, its reviews and its receipts.
        let target = new URL(messages.folderUrl, location.href);
        let locked = false;
        const endpoint = new URL(form.getAttribute('action'), document.baseURI).href;
        const shared = form.querySelector('.fw-import-description');
        const mediaId = form.querySelector('#fw-media-id');
        const mediaTitle = form.querySelector('#fw-media-title');
        const fromMedia = () => form.querySelector('[name=source]:checked')?.value === 'import';
        const panel = el('section', 'fw-queue');
        panel.setAttribute('aria-label', messages.selection);
        const heading = el('div', 'fw-queue-heading');
        const total = el('span');
        heading.append(el('strong', '', messages.selection), total);
        const report = el('div', 'fw-queue-report');
        report.setAttribute('role', 'status');
        report.setAttribute('aria-atomic', 'true');
        const removed = el('div', 'fw-queue-undo');
        const removedName = el('span');
        removedName.setAttribute('role', 'status');
        removed.append(removedName, button(messages.undo, undo));
        list.before(panel);
        panel.append(heading, report, list, removed);
        list.hidden = false;
        input.multiple = true;

        let files = [], media = null, busy = false;
        const history = [];
        const current = () => fromMedia() ? (media ? [media] : []) : files;
        const active = () => current().filter(item => !item.removed);

        function summary() {
            const selected = active();
            const count = selected.length;
            const last = !fromMedia() && history.at(-1);
            panel.hidden = !count && !last;
            heading.hidden = !count;
            total.textContent = count + ' ' + (count === 1 ? messages.file : messages.files) +
                (fromMedia() ? '' : ' · ' + size(selected.reduce((sum, item) => sum + item.file.size, 0)));
            removed.hidden = !last;
            removedName.textContent = last ? messages.removed + ' — ' + last.name : '';
            const saved = selected.filter(item => item.state === 'saved').length;
            const pending = selected.filter(item => item.state === 'duplicate').length;
            const failed = selected.filter(item => item.state === 'failed').length;
            const unknown = selected.filter(item => item.state === 'unknown').length;
            report.hidden = !count || !selected.some(item => item.state !== 'ready');
            report.dataset.tone = failed || unknown ? 'error' : pending ? 'review' : 'success';
            const parts = [pair(messages.added, saved, count)];
            if (failed) parts.push(messages.notAdded + ' · ' + failed);
            if (pending) parts.push(messages.needsReview + ' · ' + pending);
            if (unknown) parts.push(messages.unconfirmed + ' · ' + unknown);
            report.textContent = parts.join('   /   ');
            // Only untouched entries use the main button. Other actions are per row.
            submit.disabled = busy || (current().length > 0 && !selected.some(item => item.state === 'ready'));
            shared.hidden = !fromMedia() && files.length > 0;
            const field = shared.querySelector('textarea');
            field.disabled = shared.hidden;
            field.readOnly = fromMedia() && ['saved', 'unknown'].includes(media?.state);
        }

        function display() {
            list.replaceChildren(...active().map(item => item.row));
            summary();
        }

        function syncInput() {
            if (typeof DataTransfer !== 'function') return;
            const data = new DataTransfer();
            active().forEach(item => data.items.add(item.file));
            input.files = data.files;
        }

        function remove(item) {
            if (busy || ['saved', 'unknown'].includes(item.state)) return;
            item.removed = true;
            history.push(item);
            syncInput();
            display();
            removed.querySelector('button').focus();
        }

        function undo() {
            if (busy || fromMedia() || !history.length) return;
            const item = history.pop();
            item.removed = false;
            syncInput();
            display();
            item.drop.focus();
        }

        function row(file, id = '') {
            const name = file ? file.name : mediaTitle.textContent;
            const item = { file, id, name, state: 'ready' };
            const li = el('li', 'fw-upload-item');
            item.row = li;
            const icon = el('img', 'fw-queue-icon');
            const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
            icon.alt = '';
            icon.src = messages.icons + (messages.formats.includes(ext) ? ext : 'file') + '.svg';
            const info = el('div', 'fw-queue-info');
            info.append(el('strong', 'fw-queue-name', name));
            const status = el('span', 'fw-queue-state');
            status.setAttribute('role', 'status');
            status.setAttribute('aria-live', 'off');
            item.status = status;
            status.append(el('span', 'screen-reader-text', messages.ready), el('span', '', messages.pending));
            status.lastElementChild.setAttribute('aria-hidden', 'true');
            li.append(icon, info, status);
            if (file) {
                const details = el('details', 'fw-queue-description');
                const toggle = el('summary', '', messages.addNote);
                toggle.setAttribute('aria-label', messages.description + ' — ' + name);
                const field = el('textarea');
                field.rows = 2;
                field.dataset.description = '';
                field.setAttribute('aria-label', messages.description + ' — ' + name);
                field.addEventListener('input', () => {
                    toggle.textContent = field.value ? messages.withNote : messages.addNote;
                });
                field.addEventListener('invalid', () => { details.open = true; });
                details.append(toggle, field, el('output', 'fw-description-count', '0 / 400'));
                item.description = field;
                item.drop = button('', () => remove(item), 'fw-queue-remove');
                item.drop.setAttribute('aria-label', messages.remove + ' — ' + name);
                item.drop.title = messages.remove;
                item.drop.append(el('span', 'dashicons dashicons-no-alt'));
                item.drop.firstChild.setAttribute('aria-hidden', 'true');
                info.append(el('span', 'fw-queue-size', size(file.size)), details);
                li.append(item.drop);
                if (!messages.allowAllTypes && !messages.formats.includes(ext)) {
                    status.textContent = messages.problems.format[0];
                }
            }
            item.problem = el('div', 'fw-queue-problem');
            item.review = el('div', 'fw-duplicate-review fw-warning');
            item.problem.hidden = item.review.hidden = true;
            li.append(item.problem, item.review);
            return item;
        }

        function failure(item, code) {
            const [label, help] = messages.problems[code];
            const box = item.problem;
            item.state = uncertain.has(code) ? 'unknown' : 'failed';
            item.status.textContent = label;
            const large = code === 'size' && item.file?.size > Number(messages.maxBytes);
            const detail = large ? pair(messages.overLimit, size(item.file.size), size(Number(messages.maxBytes))) : help;
            box.replaceChildren(el('span', '', detail));
            if (item.state === 'unknown') {
                box.append(link(messages.verifyFolder, target.href));
            } else if (retryable.has(code)) {
                const retry = button(messages.retry, () => send([item]));
                retry.setAttribute('aria-label', messages.retry + ' — ' + item.name);
                box.append(retry);
            }
            box.hidden = false;
        }

        function review(item, value) {
            if (!['url', 'name', 'location', 'proof'].every(key => typeof value[key] === 'string' && value[key])) {
                throw new Error();
            }
            const existing = link(messages.viewExisting, value.url);
            const keep = button(messages.keepCopy, () => send([item], value));
            item.state = 'duplicate';
            item.status.textContent = messages.duplicate;
            item.review.replaceChildren(
                el('strong', '', messages.duplicate), el('p', '', messages.duplicateHelp),
                el('p', '', value.name + ' · ' + value.location),
                el('p', 'fw-copy-filename', messages.importAs + ' ' + (value.import_name || item.name)),
                existing, keep
            );
            item.review.hidden = false;
        }

        async function send(selection, decision = null) {
            if (busy || !selection.length || !form.reportValidity()) return;
            const fields = new FormData(form);
            fields.delete('file');
            fields.delete('description');
            fields.delete('duplicate_proof');
            fields.delete('import_name');
            const controls = [...form.querySelectorAll('input,select,button,textarea')].filter(control => !control.disabled);
            let feedback = '';
            if (dialog) {
                if (!locked) {
                    target.searchParams.set('folder_id', fields.get('folder_id'));
                    if (fields.get('folder_id') === '0') target.searchParams.set('collection', 'unfiled');
                    else target.searchParams.delete('collection');
                }
                fields.set('folder_id', target.searchParams.get('folder_id'));
                dialog.querySelector('.fw-modal-close').disabled = true;
                fields.set('fw_dialog', '1');
            }
            busy = true;
            form.setAttribute('aria-busy', 'true');
            panel.inert = true;
            controls.forEach(control => { control.disabled = true; });
            try {
                for (const item of selection) {
                    item.review.hidden = item.problem.hidden = true;
                    item.row.dataset.state = 'sending';
                    item.status.textContent = messages.sending;
                    try {
                        const data = new FormData();
                        fields.forEach((value, key) => data.append(key, value));
                        data.set('fw_queue', '1');
                        if (item.file) data.set('file', item.file, item.name);
                        data.set('description', item.description?.value ?? shared.querySelector('textarea').value);
                        // A duplicate decision is scoped to the button on this row.
                        if (decision && selection.length === 1) {
                            data.set('duplicate_proof', decision.proof);
                            data.set('import_name', decision.import_name || '');
                        }
                        const result = await request(endpoint, data);
                        if (result.saved) {
                            changed = true;
                            feedback = result.feedback || '';
                            item.state = 'saved';
                            item.status.textContent = messages.saved;
                        } else if (result.duplicate) {
                            review(item, result.duplicate);
                        } else {
                            failure(item, result.code);
                        }
                    } catch {
                        failure(item, 'unconfirmed');
                    }
                    item.row.dataset.state = item.state;
                    if (item.file && ['saved', 'unknown'].includes(item.state)) {
                        item.description.readOnly = true;
                        item.drop.hidden = true;
                        item.description.closest('details').hidden = !item.description.value;
                    }
                }
            } finally {
                controls.forEach(control => { control.disabled = false; });
                panel.inert = false;
                busy = false;
                form.removeAttribute('aria-busy');
                summary();
                if (dialog) {
                    // Closing must refresh the chosen location even after switching sources.
                    changed ||= selection.some(item => item.state === 'unknown');
                    locked ||= selection.some(item => ['saved', 'unknown', 'duplicate'].includes(item.state));
                    destination.disabled = locked;
                    dialog.querySelector('.fw-modal-close').disabled = false;
                }
            }
            if (dialog && active().length && active().every(item => item.state === 'saved')) {
                finish(feedback);
            } else if (!report.hidden) {
                report.focus({ preventScroll: true });
                heading.scrollIntoView({ block: dialog ? 'start' : 'nearest' });
            }
        }

        const showFiles = () => {
            if (busy) return;
            history.length = 0;
            const previous = files;
            files = Array.from(input.files, file => row(file));
            const note = shared.querySelector('textarea');
            if (!previous.length && files.length && note.value) {
                files[0].description.value = note.value;
                note.value = '';
                note.setCustomValidity('');
            }
            display();
            files[0]?.description.dispatchEvent(new Event('input', { bubbles: true }));
        };
        function syncSource() {
            if (busy) return;
            if (fromMedia()) {
                const id = mediaId.value;
                if (!Number(id)) media = null;
                else if (media?.id !== id) media = row(null, id);
            }
            display();
        }


        // A normal link remains available when dialogs or the enhanced queue are unavailable.
        const opener = dialog?.dataset.locationReady && document.querySelector('[data-fw-open-import]');
        let changed = false;
        const dirty = () => active().some(item => item.state !== 'saved') ||
            (!shared.hidden && !shared.querySelector('textarea').readOnly && shared.querySelector('textarea').value);
        const guard = event => {
            if (busy || dirty()) {
                event.preventDefault();
                event.returnValue = '';
            }
        };
        function finish(feedback) {
            const url = new URL(target.href);
            if (url.origin !== location.origin) return;
            if (feedback) {
                url.searchParams.set('result', 'success');
                url.searchParams.set('fw_operation', 'import_selection');
                url.searchParams.set('fw_feedback', feedback);
            }
            window.removeEventListener('beforeunload', guard);
            dialog.close();
            // The folder's first page (newest first) avoids hiding uploads behind a stale filter.
            location.replace(url.href);
        }
        function cancel(event) {
            event.preventDefault();
            if (busy || (dirty() && !window.confirm(messages.discard))) return;
            if (changed) {
                finish();
                return;
            }
            window.removeEventListener('beforeunload', guard);
            dialog.close();
            files = [];
            media = null;
            history.length = 0;
            locked = false;
            form.reset();
            form.querySelectorAll('details').forEach(node => { node.open = false; });
            form.querySelector('[name=source]:checked')?.dispatchEvent(new Event('change'));
            form.querySelector('[name=policy_type]')?.dispatchEvent(new Event('change'));
            if (mediaId) mediaId.value = '0';
            if (mediaTitle) mediaTitle.textContent = '';
            display();
            opener.focus({ preventScroll: true });
        }
        if (opener && typeof dialog.showModal === 'function') {
            opener.setAttribute('aria-haspopup', 'dialog');
            opener.addEventListener('click', event => {
                if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (dialog.open) return;
                dialog.showModal();
                dialog.querySelector('h2').focus({ preventScroll: true });
                dialog.querySelector('.fw-task').scrollTop = 0;
                window.addEventListener('beforeunload', guard);
            });
            dialog.addEventListener('cancel', cancel);
            dialog.querySelectorAll('[data-fw-cancel-import]').forEach(control => control.addEventListener('click', cancel));
        }

        report.tabIndex = -1;
        input.addEventListener('change', showFiles);
        mediaId?.addEventListener('change', syncSource);
        form.querySelectorAll('[name=source]').forEach(control => control.addEventListener('change', syncSource));
        zone.addEventListener('dragover', event => {
            event.preventDefault();
            if (!busy) zone.classList.add('fw-drop-active');
        });
        zone.addEventListener('dragleave', () => zone.classList.remove('fw-drop-active'));
        zone.addEventListener('drop', event => {
            event.preventDefault();
            zone.classList.remove('fw-drop-active');
            if (!busy && !fromMedia() && event.dataTransfer?.files.length) {
                input.files = event.dataTransfer.files;
                showFiles();
            }
        });
        form.addEventListener('submit', event => {
            if (fromMedia() && !Number(mediaId.value)) {
                if (!dialog) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                mediaTitle.textContent = window.filewardenUpload.media;
                form.querySelector('#fw-media-picker').focus();
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            if (busy) return;
            if (fromMedia() && media?.id !== mediaId.value) syncSource();
            send(active().filter(item => item.state === 'ready'));
        }, true);
        syncSource();
    });
});
