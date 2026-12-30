<?php
/** Disposable WordPress fixture for import-queue-browser.cjs. */
use FileWarden\{AuditService, DocumentService, PermissionService, Repository, StorageService};

if ( ! defined( 'WP_CLI' ) || ! WP_CLI || '1' !== getenv( 'FILEWARDEN_TESTING' )
	|| '127.0.0.1' !== wp_parse_url( home_url(), PHP_URL_HOST ) || ! str_contains( DB_NAME, 'assets' )
	|| realpath( ABSPATH . '..' ) !== realpath( getenv( 'FW_TEST_ROOT' ) ) || ! defined( 'FILEWARDEN_STORAGE_DIR' ) ) {
	exit( 1 );
}
wp_set_current_user( 1 );
delete_option( 'filewarden_first_setup' );
update_option( 'filewarden_upload_mb', 1 );
$repository = new Repository();
$storage    = new StorageService( FILEWARDEN_STORAGE_DIR, array( ABSPATH ), true );
$service    = new DocumentService( $repository, new PermissionService( array( $repository, 'folder' ) ), $storage, new AuditService() );
$parent     = $service->create_folder( 'Documentation', 0, array( 'type' => 'roles', 'roles' => array( 'administrator' ) ) );
$nested     = $service->create_folder( 'Notices', $parent, array( 'type' => 'inherit' ) );
$ids        = array(
	'nested' => $nested,
	'parent' => $parent,
	'public' => $service->create_folder( 'Guides & Notices', 0, array( 'type' => 'public' ) ),
	'child'  => $service->create_folder( 'Restricted by parent', $parent, array( 'type' => 'public' ) ),
);
// This manager may create and upload, but cannot read the administrator's folders.
$limited_id = wp_insert_user(
	array(
		'user_login' => 'fw_limited',
		'user_pass'  => 'disposable-test-password',
		'role'       => 'subscriber',
	)
);
if ( is_wp_error( $limited_id ) ) {
	exit( 1 );
}
$limited = get_user_by( 'id', $limited_id );
foreach ( array( 'filewarden_manage_settings', 'filewarden_manage_permissions', 'filewarden_upload_files' ) as $cap ) {
	$limited->add_cap( $cap );
}
foreach ( array( 'en_US', 'fr_FR' ) as $lang ) {
	$media = wp_upload_bits( "FileWarden-$lang.txt", null, "FileWarden demo media $lang\n" );
	if ( $media['error'] ) {
		exit( 1 );
	}
	$id = wp_insert_attachment(
		array(
			'post_title'     => "FileWarden-$lang",
			'post_mime_type' => 'text/plain',
			'post_status'    => 'inherit',
		),
		$media['file']
	);
	if ( ! $id ) {
		exit( 1 );
	}
	$ids[ $lang ] = $id;
}
file_put_contents( getenv( 'FW_TEST_ROOT' ) . '/ids.json', wp_json_encode( $ids ) );
