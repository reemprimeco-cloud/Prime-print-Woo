<?php
/**
 * A clear message when Deema fails at checkout.
 *
 * When the Deema gateway's API call fails it returns a "failure" result with
 * no notice attached, and WooCommerce's checkout script then falls back to
 * its generic "There was an error processing your order…" text — which tells
 * the customer nothing they can act on. checkout.js swaps that fallback for
 * this message, but only while Deema is the selected payment method.
 *
 * @package PrimePrinting
 */

defined( 'ABSPATH' ) || exit;

/**
 * Hand the message to wc_checkout_params so checkout.js can read it.
 *
 * @param array|false $params Script data.
 * @param string      $handle Script handle.
 * @return array|false
 */
function prime_deema_error_script_data( $params, $handle ) {
	if ( 'wc-checkout' === $handle && is_array( $params ) ) {
		$params['prime_deema_error'] = __( 'Deema is not available right now, so your order was not placed. Please choose another payment method, such as KNET, card or cash on delivery, and try again.', 'prime-printing' );
	}

	return $params;
}
add_filter( 'woocommerce_get_script_data', 'prime_deema_error_script_data', 10, 2 );
