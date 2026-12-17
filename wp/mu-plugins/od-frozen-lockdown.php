<?php
/**
 * Plugin Name: OD frozen lockdown
 * Description: Nobody logs in to this copy. Every request is anonymous whatever
 * cookie it carries, and a password login always fails. WP-CLI is unaffected,
 * because it sets its user directly rather than through these filters.
 *
 * Installed only on the frozen read-only copy, never on a live install.
 * Remove this file to restore logins. Written for PHP 7.0.
 */

add_filter( 'determine_current_user', '__return_zero', PHP_INT_MAX );

add_filter(
	'authenticate',
	function () {
		return new WP_Error( 'od_frozen', 'Login is disabled on this copy.' );
	},
	PHP_INT_MAX
);
