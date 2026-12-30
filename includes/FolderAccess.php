<?php
/** Read-only explanation of folder policies in the library.
 *
 * @package FileWarden
 */

namespace FileWarden;

/** Present the path already checked by PermissionService for the breadcrumb. */
final class FolderAccess {

	/**
	 * Count roles only if one complete selection satisfies every other selection.
	 * Otherwise an account can meet different conditions with different roles.
	 * This summary is never used to authorize a request.
	 *
	 * @param array $rules Validated policies from the access chain.
	 * @return array Audience, distinct role IDs, and exact count when available.
	 */
	public static function summary( array $rules ) {
		$type   = 'public';
		$roles  = array();
		$common = null;
		$limit  = PHP_INT_MAX;
		foreach ( $rules as $rule ) {
			if ( 'authenticated' === $rule['type'] ) {
				$type = 'authenticated';
			}
			if ( 'roles' !== $rule['type'] ) {
				continue;
			}
			$set    = array_fill_keys( $rule['roles'], true );
			$roles += $set;
			$common = null === $common ? $set : array_intersect_key( $common, $set );
			$limit  = min( $limit, count( $set ) );
		}
		return array(
			'type'  => $roles ? 'roles' : $type,
			'roles' => array_keys( $roles ),
			'count' => null !== $common && count( $common ) === $limit ? $limit : null,
		);
	}

	/** Render a native disclosure; no extra ancestor queries or script needed.
	 *
	 * @param array|null $path Readable breadcrumb records or null if incomplete.
	 */
	public static function render( ?array $path ) {
		if ( ! $path ) {
			echo '<span class="filewarden-policy">' . esc_html__( 'Access unavailable', 'filewarden' ) . '</span>';
			return;
		}
		$summary = self::summary( array_column( $path, 'policy' ) );
		$count   = $summary['count'];
		$icon    = 'public' === $summary['type'] ? 'dashicons dashicons-admin-site-alt3' : 'fw-action-icon fw-icon-lock-keyhole';
		$label   = $summary['roles'] ? __( 'Restricted access', 'filewarden' ) : AccessSummary::label( $summary );
		echo '<details class="filewarden-access fw-folder-access"><summary><span class="filewarden-policy"><span class="' . esc_attr( $icon ) . '" aria-hidden="true"></span>' . esc_html( $label );
		if ( $summary['roles'] ) {
			echo ' · ' . esc_html( self::role_count( $count ) );
		}
		echo '</span><span class="fw-folder-access-toggle"><span>' . esc_html__( 'Understand access', 'filewarden' ) . '</span><span>' . esc_html__( 'Hide details', 'filewarden' ) . '</span><span class="dashicons dashicons-arrow-down-alt2" aria-hidden="true"></span></span></summary>';
		$reason = match ( true ) {
			'public' === $summary['type']        => __( 'Anyone can read this folder, even without an account.', 'filewarden' ),
			'authenticated' === $summary['type'] => __( 'You must be signed in to read this folder.', 'filewarden' ),
			null === $count                      => __( 'Each column that lists roles requires a match. One account can meet these conditions with different roles.', 'filewarden' ),
			count( $summary['roles'] ) === $count => __( 'Any one of the checked roles is enough to read this folder.', 'filewarden' ),
			default                              => __( 'One role checked in every column that lists roles is enough to read this folder.', 'filewarden' ),
		};
		echo '<div class="fw-folder-access-body"><p><span class="fw-action-icon fw-icon-info" aria-hidden="true"></span>' . esc_html( $reason ) . '</p>';
		if ( $summary['roles'] || 'public' === $summary['type'] ) {
			self::matrix( $path, $summary['roles'] );
		} elseif ( count( $path ) > 1 ) {
			echo '<dl>';
			foreach ( array_reverse( $path ) as $folder ) {
				echo '<dt>' . esc_html( $folder['name'] ) . '</dt><dd>' . esc_html( AccessSummary::label( $folder['policy'] ) ) . '</dd>';
			}
			echo '</dl>';
		}
		if ( 'public' !== $summary['type'] ) {
			echo '<p class="description">' . esc_html__( 'Accounts with global read access can still read this folder.', 'filewarden' ) . '</p>';
		}
		echo '</div></details>';
	}

	/** Format an exact role count or indicate that several conditions apply.
	 *
	 * @param int|null $count Number of sufficient roles, when known.
	 * @return string Localized short label.
	 */
	public static function role_count( ?int $count ): string {
		/* translators: %s: number of distinct roles, any of which is sufficient for reading. */
		return null === $count ? __( 'Multiple conditions', 'filewarden' ) : sprintf( _n( '%s role', '%s roles', $count, 'filewarden' ), number_format_i18n( $count ) );
	}

	/** Use the same ordered folder columns for folder and document explanations.
	 *
	 * @param array $path Authorized folders, starting with the current one.
	 * @param array $roles Unique role IDs across all applicable rules.
	 * @param array $extra Additional named policies for retained rules and the file.
	 */
	public static function matrix( array $path, array $roles, array $extra = array() ) {
		$columns = array_reverse( $path, true );
		foreach ( $extra as $column ) {
			$columns[] = $column;
		}
		$caption = $extra ? __( 'Document access by level', 'filewarden' ) : ( $roles ? __( 'Folder access by role', 'filewarden' ) : __( 'Public access by folder', 'filewarden' ) );
		$heading = $roles ? __( 'WordPress role', 'filewarden' ) : __( 'Read access', 'filewarden' );
		$deep    = count( $columns ) > 2;
		if ( $deep ) {
			echo '<p class="fw-folder-access-hint">' . esc_html__( 'Scroll horizontally to compare the folder levels.', 'filewarden' ) . '</p>';
		}
		echo '<div class="fw-folder-access-table"' . ( $deep ? ' tabindex="0" role="region" aria-label="' . esc_attr( $caption ) . '"' : '' ) . '>';
		echo '<table><caption class="screen-reader-text">' . esc_html( $caption ) . '</caption><thead><tr><th scope="col">' . esc_html( $heading ) . '</th>';
		foreach ( $columns as $depth => $folder ) {
			if ( isset( $folder['title'] ) ) {
				echo '<th scope="col">' . esc_html( $folder['title'] ) . '</th>';
				continue;
			}
			$title = match ( $depth ) {
				0       => __( 'Current folder', 'filewarden' ),
				1       => __( 'Parent folder', 'filewarden' ),
				default => __( 'Higher level', 'filewarden' ),
			};
			echo '<th scope="col"><small>' . esc_html( $title ) . '</small>' . esc_html( $folder['name'] ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		if ( $roles ) {
			self::role_rows( $columns, $roles );
		} else {
			$authenticated = in_array( 'authenticated', array_column( array_column( $columns, 'policy' ), 'type' ), true );
			echo '<tr><th scope="row">' . esc_html( $authenticated ? __( 'Authenticated users', 'filewarden' ) : __( 'Everyone', 'filewarden' ) ) . '</th>';
			foreach ( $columns as $folder ) {
				if ( 'public' === $folder['policy']['type'] ) {
					echo '<td><span class="fw-role-yes" aria-hidden="true">✓</span> ' . esc_html__( 'Public', 'filewarden' ) . '</td>';
				} elseif ( 'authenticated' === $folder['policy']['type'] ) {
					echo '<td>' . esc_html__( 'Authenticated users', 'filewarden' ) . '</td>';
				} else {
					echo '<td>' . esc_html__( 'Inherited', 'filewarden' ) . '</td>';
				}
			}
			echo '</tr>';
		}
		echo '</tbody></table></div>';
	}

	/** Compare each role once by ID. Display duplicate names with their IDs.
	 *
	 * @param array $columns Authorized folders in display order, indexed by depth.
	 * @param array $roles Unique role IDs across all folders.
	 */
	private static function role_rows( array $columns, array $roles ) {
		$names  = array_map( array( AccessSummary::class, 'role_name' ), $roles );
		$counts = array_count_values( $names );
		$sets   = array();
		foreach ( $columns as $depth => $folder ) {
			$sets[ $depth ] = 'roles' === $folder['policy']['type'] ? array_fill_keys( $folder['policy']['roles'], true ) : null;
		}
		foreach ( $roles as $index => $role ) {
			$name = $names[ $index ];
			echo '<tr><th scope="row">' . esc_html( $name );
			if ( $counts[ $name ] > 1 ) {
				echo ' <code>' . esc_html( $role ) . '</code>';
			}
			echo '</th>';
			foreach ( $sets as $depth => $set ) {
				if ( null === $set ) {
					if ( 0 === $index ) {
						$rule = $columns[ $depth ]['policy'];
						echo '<td rowspan="' . esc_attr( count( $roles ) ) . '">' . esc_html( 'inherit' === $rule['type'] ? __( 'Inherited', 'filewarden' ) : AccessSummary::label( $rule ) ) . '</td>';
					}
					continue;
				}
				if ( isset( $set[ $role ] ) ) {
					echo '<td><span class="fw-role-yes" aria-hidden="true">✓</span><span class="screen-reader-text">' . esc_html__( 'Role selected', 'filewarden' ) . '</span></td>';
				} else {
					echo '<td><span class="fw-role-no" aria-hidden="true">–</span><span class="screen-reader-text">' . esc_html__( 'Role not selected', 'filewarden' ) . '</span></td>';
				}
			}
			echo '</tr>';
		}
	}
}
