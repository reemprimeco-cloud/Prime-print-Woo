<?php
/**
 * Remember my address — contact + delivery details carried to every future
 * checkout.
 *
 * Two stores, one front end (assets/js/checkout.js fills the form):
 *  - Guests (this store's default): the browser's localStorage, written by
 *    checkout.js when the order is placed. Nothing leaves the device.
 *  - Logged-in customers: user meta, written here when the order is created,
 *    so the address follows them to another phone or browser. It is printed
 *    into the checkout page as JSON for checkout.js to read.
 *
 * Gift recipient fields, company/invoice fields and the map pin are not
 * remembered — they belong to one order, not to the customer.
 *
 * Unticking the box on a later order forgets the saved address.
 *
 * @package PrimePrinting
 */

defined( 'ABSPATH' ) || exit;

const PRIME_SAVED_ADDRESS_META = 'prime_saved_checkout_address';

/**
 * The checkout fields that are remembered.
 *
 * @return string[]
 */
function prime_remembered_fields() {
	return array(
		'billing_first_name',
		'billing_phone',
		'billing_email',
		'billing_state',
		'billing_area',
		'prime_area_other',
		'prime_block',
		'prime_street',
		'prime_house_no',
		'prime_avenue',
		'prime_floor',
		'prime_apartment_no',
		'prime_house_notes',
		'prime_address_type',
	);
}

/**
 * Save (or forget) the address once the order is created.
 *
 * @param int      $order_id Order ID.
 * @param array    $posted   Posted data.
 * @param WC_Order $order    Order.
 */
function prime_save_remembered_address( $order_id, $posted, $order ) {
	$user_id = $order instanceof WC_Order ? (int) $order->get_customer_id() : 0;

	if ( ! $user_id || get_current_user_id() !== $user_id ) {
		return;
	}

	// The tick box is only absent from the POST when unticked. A request that
	// never rendered the box (old cached page) must not wipe a saved address,
	// so the marker field below tells the two cases apart.
	if ( ! isset( $_POST['prime_remember_present'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing -- WooCommerce verified the checkout nonce.
		return;
	}

	if ( empty( $_POST['prime_remember_address'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing
		delete_user_meta( $user_id, PRIME_SAVED_ADDRESS_META );
		return;
	}

	$saved = array();

	foreach ( prime_remembered_fields() as $key ) {
		if ( isset( $_POST[ $key ] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing
			$value = sanitize_text_field( wp_unslash( $_POST[ $key ] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Missing

			if ( '' !== $value ) {
				$saved[ $key ] = $value;
			}
		}
	}

	if ( $saved ) {
		update_user_meta( $user_id, PRIME_SAVED_ADDRESS_META, $saved );
	}
}
add_action( 'woocommerce_checkout_order_processed', 'prime_save_remembered_address', 20, 3 );

/**
 * The tick box, plus the saved address for checkout.js (logged-in only).
 * Printed from form-billing.php, under the address fields.
 */
function prime_render_remember_address() {
	$saved = array();

	if ( is_user_logged_in() ) {
		$meta  = get_user_meta( get_current_user_id(), PRIME_SAVED_ADDRESS_META, true );
		$saved = is_array( $meta ) ? array_intersect_key( $meta, array_flip( prime_remembered_fields() ) ) : array();
	}
	?>
	<label class="prime-check prime-check--remember">
		<input type="hidden" name="prime_remember_present" value="1">
		<input type="checkbox" name="prime_remember_address" value="1" data-prime-remember checked>
		<span><?php esc_html_e( 'Remember my details and address for next time.', 'prime-printing' ); ?></span>
	</label>
	<?php if ( $saved ) : ?>
		<script type="application/json" id="prime-saved-address"><?php echo wp_json_encode( $saved ); ?></script>
	<?php endif; ?>
	<?php
}
