<?php
/**
 * Read-only document access disclosures for the library.
 *
 * @package FileWarden
 */

namespace FileWarden;

/** Present exactly the levels traversed by the final per-document read check. */
final class DocumentAccess {
	/**
	 * Collect only the names and rules visited by PermissionService. Keep the
	 * lookup local to this row and discard the entire path on denial.
	 *
	 * @param array             $record Document to check.
	 * @param PermissionService $permissions Library permissions.
	 * @param object            $user Current reader.
	 * @return array|null Current folder first, empty for unfiled, null on denial.
	 */
	public static function readable_path( array $record, PermissionService $permissions, $user ): ?array {
		$path   = array();
		$lookup = $permissions->listing_folder_lookup();
		$reader = new PermissionService(
			static function ( $id ) use ( $lookup, &$path ) {
				$folder = $lookup( $id );
				if ( $folder ) {
					$path[] = array(
						'name'   => $folder['name'] ?? '',
						'policy' => $folder['policy'] ?? null,
					);
				}
				return $folder;
			}
		);
		return $reader->can_read( $record, $user ) ? $path : null;
	}

	/**
	 * Keep the file's own rule distinct from the actual audience.
	 *
	 * @param array $rule Validated file rule.
	 * @return string Localized short label.
	 */
	public static function rule_label( array $rule ): string {
		if ( 'inherit' === $rule['type'] ) {
			return __( 'Inherited from folder', 'filewarden' );
		}
		if ( 'roles' !== $rule['type'] ) {
			return AccessSummary::label( $rule );
		}
		$roles = array_unique( $rule['roles'] );
		return 1 === count( $roles ) ? AccessSummary::role_name( $roles[0] ) : FolderAccess::role_count( count( $roles ) );
	}

	/** Keep the retained-rule notice visible even while the matrix is closed.
	 *
	 * @param array $row Readable document.
	 */
	public static function retained_notice( array $row ) {
		if ( ! empty( $row['retained_rules'] ) ) {
			echo '<details class="fw-rule-info"><summary aria-label="' . esc_attr__( 'Previous access rules retained', 'filewarden' ) . '"><span class="fw-action-icon fw-icon-info" aria-hidden="true"></span></summary><div class="fw-rule-popup" role="note"><strong>' . esc_html__( 'Previous access rules retained', 'filewarden' ) . '</strong><p>' . esc_html__( 'This file keeps the access rules of its previous location, even after reclassification.', 'filewarden' ) . '</p></div></details>';
		}
	}

	/**
	 * Render a working link to the document sheet even without JavaScript.
	 * The full-width table only enters the active document on demand.
	 *
	 * @param array  $row Readable filed document.
	 * @param array  $path Authorized folder path.
	 * @param string $url Document sheet URL.
	 */
	public static function render( array $row, array $path, string $url ) {
		$folders  = array_column( $path, 'policy' );
		$retained = ! empty( $row['retained_rules'] ) ? $row['retained_rules'] : array();
		$summary  = FolderAccess::summary( array_merge( $folders, $retained, array( $row['policy'] ) ) );
		$icon     = 'public' === $summary['type'] ? 'dashicons dashicons-admin-site-alt3' : 'fw-action-icon fw-icon-lock-keyhole';
		$label    = match ( $summary['type'] ) {
			'roles'         => FolderAccess::role_count( $summary['count'] ),
			'authenticated' => __( 'Signed in', 'filewarden' ),
			default         => __( 'Public', 'filewarden' ),
		};
		echo '<div class="fw-document-access"><div class="fw-access-status"><a class="filewarden-policy fw-access-trigger" href="' . esc_url( $url ) . '"><span aria-hidden="true" class="' . esc_attr( $icon ) . '"></span><span>' . esc_html( $label ) . '</span><span class="screen-reader-text"> · ' . esc_html__( 'Understand access', 'filewarden' ) . ' · ' . esc_html( $row['name'] ) . '</span><span aria-hidden="true" class="dashicons dashicons-arrow-down-alt2"></span></a>';
		self::retained_notice( $row );
		echo '</div>';
		if ( 'public' === $row['policy']['type'] && 'public' !== $summary['type'] ) {
			$restricted = 'public' !== FolderAccess::summary( $folders )['type'];
			echo '<span class="fw-access-limit">' . esc_html( $restricted ? __( 'Limited by folder', 'filewarden' ) : __( 'Limited by retained rules', 'filewarden' ) ) . '</span>';
		}
		$count  = $summary['count'];
		$reason = match ( true ) {
			'public' === $summary['type']        => __( 'Anyone can read this document, even without an account.', 'filewarden' ),
			'authenticated' === $summary['type'] => __( 'You must be signed in to read this document.', 'filewarden' ),
			null === $count                      => __( 'Each column that lists roles requires a match. One account can meet these conditions with different roles.', 'filewarden' ),
			count( $summary['roles'] ) === $count => __( 'Any one of the checked roles is enough to read this document.', 'filewarden' ),
			default                              => __( 'A role checked in every column that lists roles is enough to read this document.', 'filewarden' ),
		};
		echo '<template><div class="fw-folder-access-body"><p><span class="fw-action-icon fw-icon-info" aria-hidden="true"></span>' . esc_html( $reason ) . '</p>';
		$extra = array();
		if ( $retained ) {
			echo '<p class="description">' . esc_html__( 'This file keeps the access rules of its previous location, even after reclassification.', 'filewarden' ) . '</p>';
			foreach ( $retained as $rule ) {
				$extra[] = array(
					/* translators: %s: position of the retained rule. */
					'title'  => sprintf( __( 'Retained rule %s', 'filewarden' ), number_format_i18n( count( $extra ) + 1 ) ),
					'policy' => $rule,
				);
			}
		}
		$extra[] = array(
			'title'  => __( 'File', 'filewarden' ),
			'policy' => $row['policy'],
		);
		FolderAccess::matrix( $path, $summary['roles'], $extra );
		if ( 'public' !== $summary['type'] ) {
			echo '<p class="description">' . esc_html__( 'Accounts with global read access can still read this document.', 'filewarden' ) . '</p>';
		}
		echo '</div></template></div>';
	}
}
