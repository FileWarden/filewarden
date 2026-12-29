<?php
/**
 * Safe, localized outcomes for the document import queue.
 *
 * @package FileWarden
 */

namespace FileWarden;

/** Never send filesystem, SQL, or exception text to the browser. */
final class ImportFeedback {

	/**
	 * Refine the standard form result without changing its redirect contract.
	 * Preserve uncertainty when the transaction may already have committed.
	 *
	 * @param \Throwable $error  Exception caught by the admin controller.
	 * @param string     $result Existing form result.
	 * @return string
	 */
	public static function code( \Throwable $error, $result ) {
		if ( in_array( $result, array( 'database', 'audit', 'denied' ), true ) ) {
			return $result;
		}
		$cause = 'storage' === $result ? ( $error->getPrevious() ?? $error ) : $error;
		if ( $cause instanceof StorageCheckFailed ) {
			return match ( $cause->reason ) {
				'https'                     => 'https',
				'key', 'sodium'             => 'encryption',
				'directory', 'permissions' => 'directory',
				'migration', 'identity'    => 'migration',
				default                    => 'storage',
			};
		}
		return match ( $cause->getMessage() ) {
			'Invalid filename.' => 'filename',
			'Empty file.' => 'empty',
			'Upload exceeds server limit.' => 'size',
			'Description exceeds 400 characters or is invalid.' => 'description',
			'Incomplete upload.' => 'partial',
			'Temporary upload storage unavailable.' => 'temporary',
			'Upload stopped by PHP extension.' => 'extension',
			'Content comparison unavailable.' => 'comparison',
			'Private storage must be configured and verified by the server operator.', 'Private storage is unavailable.', 'Private storage overlaps uploads.', 'Private storage overlaps a public directory or public roots cannot be verified.', 'Public roots must be known.' => 'directory',
			default => match ( $result ) {
				'transaction', 'transaction_metadata', 'transaction_missing', 'database_pending' => 'transaction',
				'duplicate' => 'name_taken',
				'storage', 'busy', 'invalid', 'unsafe_file', 'inspection', 'format', 'missing_file', 'media' => $result,
				default => 'unconfirmed',
			},
		};
	}

	/**
	 * Codes map to a short status and an actionable explanation. Only the
	 * local dictionary is used for rendering responses in the browser.
	 *
	 * @return array
	 */
	public static function problems() {
		return array(
			'size'         => array( __( 'Too large', 'filewarden' ), __( 'The file exceeds the upload limit. Choose a smaller file.', 'filewarden' ) ),
			'empty'        => array( __( 'Empty file', 'filewarden' ), __( 'This file contains no data. Check the original and select it again.', 'filewarden' ) ),
			'filename'     => array( __( 'Invalid name', 'filewarden' ), __( 'Use a shorter filename with a valid extension.', 'filewarden' ) ),
			'name_taken'   => array( __( 'Name in use', 'filewarden' ), __( 'This filename is already used in this folder. Choose another name before importing. No existing document was replaced.', 'filewarden' ) ),
			'format'       => array( __( 'Invalid format', 'filewarden' ), __( 'Check the accepted formats and make sure the file contents match its extension.', 'filewarden' ) ),
			'unsafe_file'  => array( __( 'Content refused', 'filewarden' ), __( 'File refused: unsafe content or archive limits exceeded. Scripts, macros, encrypted and nested archives are not accepted.', 'filewarden' ) ),
			'inspection'   => array( __( 'Inspection unavailable', 'filewarden' ), __( 'Secure file inspection is unavailable. Ask your host to check PHP ZIP, XML support and the private temporary directory.', 'filewarden' ) ),
			'media'        => array( __( 'Media unavailable', 'filewarden' ), __( 'Choose a local Media Library file that you are allowed to edit.', 'filewarden' ) ),
			'description'  => array( __( 'Invalid description', 'filewarden' ), __( 'Check the description and keep it within 400 characters.', 'filewarden' ) ),
			'invalid'      => array( __( 'Check settings', 'filewarden' ), __( 'Check the folder, access policy and form fields.', 'filewarden' ) ),
			'denied'       => array( __( 'Access denied', 'filewarden' ), __( 'Check your access to this folder and your permission to add documents.', 'filewarden' ) ),
			'missing_file' => array( __( 'File missing', 'filewarden' ), __( 'No complete upload was received. Select the file again and check the server upload limit.', 'filewarden' ) ),
			'partial'      => array( __( 'Incomplete transfer', 'filewarden' ), __( 'Only part of this file reached the server. Check your connection and retry.', 'filewarden' ) ),
			'temporary'    => array( __( 'Temporary storage', 'filewarden' ), __( 'PHP could not store the upload. Check the temporary directory and available space with your host.', 'filewarden' ) ),
			'extension'    => array( __( 'Transfer stopped', 'filewarden' ), __( 'A PHP extension stopped the upload. Ask your host to check the server logs.', 'filewarden' ) ),
			'busy'         => array( __( 'Operation in progress', 'filewarden' ), __( 'Another operation is using this folder. Try again in a moment.', 'filewarden' ) ),
			'storage'      => array( __( 'Storage failed', 'filewarden' ), __( 'The file could not be written or verified. Check private storage and available space in Diagnostics.', 'filewarden' ) ),
			'directory'    => array( __( 'Storage unavailable', 'filewarden' ), __( 'Check the private directory and server write permissions in Storage and security.', 'filewarden' ) ),
			'https'        => array( __( 'HTTPS check failed', 'filewarden' ), __( 'FileWarden could not confirm that private storage is protected. Run Diagnostics before retrying.', 'filewarden' ) ),
			'encryption'   => array( __( 'Encryption unavailable', 'filewarden' ), __( 'Check encryption in Diagnostics. Keep the existing key and your backup.', 'filewarden' ) ),
			'migration'    => array( __( 'Storage check required', 'filewarden' ), __( 'Check the storage location and migration status in Storage and security before importing.', 'filewarden' ) ),
			'comparison'   => array( __( 'Comparison failed', 'filewarden' ), __( 'FileWarden could not check for duplicates. Verify access to stored files in Diagnostics.', 'filewarden' ) ),
			'transaction'  => array( __( 'Database unavailable', 'filewarden' ), __( 'Database checks prevented this import. Review the database section in Diagnostics.', 'filewarden' ) ),
			'database'     => array( __( 'Database error', 'filewarden' ), __( 'FileWarden could not confirm that the document was recorded in the selected folder. Check the list before retrying.', 'filewarden' ) ),
			'audit'        => array( __( 'Audit error', 'filewarden' ), __( 'The import could not be confirmed because audit logging failed. Reload the folder before retrying.', 'filewarden' ) ),
			'forbidden'    => array( __( 'Request refused', 'filewarden' ), __( 'The server refused the request. Refresh the page and check your session and permissions.', 'filewarden' ) ),
			'request_size' => array( __( 'Request too large', 'filewarden' ), __( 'The server refused the size of the request. Check the web server and PHP upload limits.', 'filewarden' ) ),
			'network'      => array( __( 'Not confirmed', 'filewarden' ), __( 'The connection was interrupted. Check the folder before sending this file again.', 'filewarden' ) ),
			'unconfirmed'  => array( __( 'Not confirmed', 'filewarden' ), __( 'The server did not confirm the import. Check the folder before sending this file again.', 'filewarden' ) ),
		);
	}
}
