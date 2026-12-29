<?php
use FileWarden\FolderAccess;
use FileWarden\Policy;
use PHPUnit\Framework\TestCase;

final class FolderAccessTest extends TestCase {
	private static function roles( string ...$roles ): array {
		return array( 'type' => 'roles', 'roles' => $roles );
	}

	public function test_inheritance_and_public_child_never_mask_a_restriction(): void {
		$rules = array( array( 'type' => 'inherit' ), array( 'type' => 'public' ) );
		self::assertSame( 'public', FolderAccess::summary( $rules )['type'] );
		$rules[] = array( 'type' => 'authenticated' );
		self::assertSame( 'authenticated', FolderAccess::summary( $rules )['type'] );
		$rules[] = self::roles( 'reader', 'editor', 'council', 'editor' );
		$rules[] = self::roles( 'council' );
		$summary = FolderAccess::summary( $rules );
		self::assertSame( 'roles', $summary['type'] );
		self::assertSame( 1, $summary['count'] );
		self::assertSame( array( 'reader', 'editor', 'council' ), $summary['roles'] );
	}

	public function test_narrower_folder_and_distinct_role_ids(): void {
		$rules = array(
			self::roles( 'admin', 'council', 'adviser' ),
			self::roles( 'admin', 'adviser', 'owner_a', 'council', 'owner_b' ),
		);
		self::assertSame( 3, FolderAccess::summary( $rules )['count'] );
		self::assertCount( 5, FolderAccess::summary( $rules )['roles'] );
		self::assertSame( 3, FolderAccess::summary( array_reverse( $rules ) )['count'] );
	}

	public function test_a_count_never_misrepresents_multi_role_accounts(): void {
		// Exhaust three levels, including disjoint filters and a non-empty intersection
		// that does not cover every authorized combination of roles.
		$sets = array( array(), array( 'a' ), array( 'b' ), array( 'c' ), array( 'a', 'b' ),
			array( 'a', 'c' ), array( 'b', 'c' ), array( 'a', 'b', 'c' ) );
		$policies = array_map( fn( $set ) => self::roles( ...$set ), array_slice( $sets, 1 ) );
		foreach ( $policies as $child ) {
			foreach ( $policies as $parent ) {
				foreach ( $policies as $root ) {
					$rules = array( $child, $parent, $root );
					$allowed = static fn( $roles ) => Policy::allows( $child, true, $roles )
						&& Policy::allows( $parent, true, $roles ) && Policy::allows( $root, true, $roles );
					$single = array_filter( array( 'a', 'b', 'c' ), fn( $role ) => $allowed( array( $role ) ) );
					$expected = count( $single );
					foreach ( $sets as $account ) {
						if ( $allowed( $account ) !== (bool) array_intersect( $single, $account ) ) {
							$expected = null;
							break;
						}
					}
					self::assertSame( $expected, FolderAccess::summary( $rules )['count'] );
				}
			}
		}
	}
}
