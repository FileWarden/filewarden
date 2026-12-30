<?php
/** Disposable WordPress fixture for document-access-browser.cjs. */
use FileWarden\{AuditService, DocumentService, PermissionService, Repository, StorageService};

if ( ! defined( 'WP_CLI' ) || ! WP_CLI || '1' !== getenv( 'FILEWARDEN_TESTING' )
	|| '127.0.0.1' !== wp_parse_url( home_url(), PHP_URL_HOST ) || ! str_contains( DB_NAME, 'assets' )
	|| realpath( ABSPATH . '..' ) !== realpath( getenv( 'FW_TEST_ROOT' ) ) || ! defined( 'FILEWARDEN_STORAGE_DIR' ) ) {
	exit( 1 );
}
wp_set_current_user( 1 );
delete_option( 'filewarden_first_setup' );
$repo    = new Repository();
$perms   = new PermissionService( array( $repo, 'folder' ) );
$storage = new StorageService( FILEWARDEN_STORAGE_DIR, array( ABSPATH ), true );
$service = new DocumentService( $repo, $perms, $storage, new AuditService() );
add_role( 'fw_council', 'Conseil Syndical', array( 'read' => true ) );
add_role( 'fw_owner', 'Copropriétaire', array( 'read' => true ) );
$roles   = static fn( ...$names ) => array( 'type' => 'roles', 'roles' => $names );
$inherit = array( 'type' => 'inherit' );
$public  = array( 'type' => 'public' );
$auth    = array( 'type' => 'authenticated' );
$parent  = $service->create_folder( 'Copropriété', 0, $roles( 'administrator', 'fw_council', 'fw_owner' ) );
$folder  = $service->create_folder( 'Fiches conseils', $parent, $inherit );
$guides  = $service->create_folder( 'Guides & Notices', 0, $public );
$ids     = array( 'nested' => $folder, 'public' => $guides );
$readers = array( new WP_User( 0 ), wp_get_current_user() );
foreach ( array( 'subscriber', 'fw_council', 'fw_owner', 'editor' ) as $role ) {
	$id = wp_insert_user(
		array(
			'user_login' => 'test_' . $role,
			'user_pass'  => 'disposable-test-password',
			'role'       => $role,
		)
	);
	if ( is_wp_error( $id ) ) {
		exit( 1 );
	}
	$user = new WP_User( $id );
	if ( 'editor' === $role ) {
		$user->add_role( 'fw_council' );
	}
	$user->add_cap( 'filewarden_manage_settings' );
	$user->add_cap( 'filewarden_manage_permissions' );
	$user->add_cap( 'filewarden_upload_files' );
	$readers[] = $user;
}
foreach ( array(
	array( 'Reglement', $folder, $inherit ),
	array( 'Budget', $folder, $roles( 'fw_council' ) ),
	array( 'Notice', $folder, $public ),
	array( 'Contrats', $folder, $roles( 'fw_owner', 'editor' ) ),
	array( 'Guide', $guides, $inherit ),
	array( 'Annuaire', $guides, $auth ),
	array( 'Archive', $guides, $public ),
) as list( $name, $destination, $rule ) ) {
	$file = wp_upload_bits( $name . '.txt', null, "FileWarden Demo - $name\n" );
	if ( $file['error'] ) {
		exit( 1 );
	}
	$attachment = wp_insert_attachment(
		array( 'post_title' => $name, 'post_mime_type' => 'text/plain', 'post_status' => 'inherit' ),
		$file['file']
	);
	$meta = $service->import_media( $attachment, $destination, $rule );
	$row  = $repo->document( $meta['id'] );
	if ( 'Archive' === $name ) {
		// Previous folder no longer exists. No current folder carries this rule.
		$repo->update_document( $row['id'], array( 'retained_rules' => wp_json_encode( array( $roles( 'fw_owner' ) ) ) ) );
		$row = $repo->document( $meta['id'] );
	}
	$ids['access'][ $name ] = array_map( static fn( $reader ) => $perms->can_read( $row, $reader ), $readers );
}
file_put_contents( getenv( 'FW_TEST_ROOT' ) . '/ids.json', wp_json_encode( $ids ) );
