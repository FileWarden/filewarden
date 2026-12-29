<?php
use FileWarden\ImportFeedback;
use FileWarden\StorageCheckFailed;
use PHPUnit\Framework\TestCase;

final class ImportFeedbackTest extends TestCase {

	public function test_input_failures_are_distinct_and_actionable(): void {
		$cases = array(
			'Invalid filename.'                     => 'filename',
			'Empty file.'                           => 'empty',
			'Upload exceeds server limit.'          => 'size',
			'Incomplete upload.'                    => 'partial',
			'Temporary upload storage unavailable.' => 'temporary',
			'Upload stopped by PHP extension.'      => 'extension',
			'Content comparison unavailable.'       => 'comparison',
		);
		foreach ( $cases as $message => $code ) {
			self::assertSame( $code, ImportFeedback::code( new InvalidArgumentException( $message ), 'invalid' ) );
		}
	}

	public function test_private_errors_never_become_browser_messages(): void {
		$private = new RuntimeException( 'SQL /private/path/token' );
		self::assertSame( 'unconfirmed', ImportFeedback::code( $private, 'failed' ) );
		foreach ( array( 'denied', 'busy', 'media', 'storage', 'format', 'inspection', 'unsafe_file', 'missing_file' ) as $code ) {
			self::assertSame( $code, ImportFeedback::code( $private, $code ) );
		}
		self::assertSame( 'transaction', ImportFeedback::code( $private, 'transaction_metadata' ) );
		self::assertSame( 'name_taken', ImportFeedback::code( new UnexpectedValueException(), 'duplicate' ) );
	}

	public function test_storage_cause_and_uncertain_outcomes_do_not_cross(): void {
		foreach ( array( 'https' => 'https', 'permissions' => 'directory', 'key' => 'encryption', 'identity' => 'migration', 'unknown' => 'storage' ) as $reason => $expected ) {
			$cause = new StorageCheckFailed( $reason, 'private data' );
			$error = new RuntimeException( 'Upload failed at storage.', 0, $cause );
			self::assertSame( $expected, ImportFeedback::code( $error, 'storage' ) );
			foreach ( array( 'database', 'audit', 'denied' ) as $final ) {
				self::assertSame( $final, ImportFeedback::code( $error, $final ) );
			}
		}
	}
}
