document.addEventListener('DOMContentLoaded', () => {
	const button = document.getElementById('fw-media-picker');
	if (!button || !window.wp?.media) {
		return;
	}
	const picker = wp.media({
		title: button.textContent,
		library: window.filewardenMedia?.allowAllTypes ? {} : { type: window.filewardenMedia?.types || ['application/pdf', 'image/jpeg', 'image/png'] },
		multiple: false
	});
	picker.on('select', () => {
		const attachment = picker.state().get('selection').first();
		if (attachment) {
			const id = document.getElementById('fw-media-id');
			id.value = attachment.id;
			document.getElementById('fw-media-title').textContent = attachment.get('filename');
			id.dispatchEvent(new Event('change', { bubbles: true }));
		}
	});
	// WordPress mounts its picker under body, outside the native dialog's focus scope.
	const dialog = button.closest('.fw-upload-dialog');
	picker.on('close', () => {
		if (!dialog || dialog.open || !dialog.isConnected) return;
		dialog.showModal();
		button.focus();
	});
	button.addEventListener('click', () => {
		if (dialog?.open) dialog.close();
		picker.open();
	});
});
