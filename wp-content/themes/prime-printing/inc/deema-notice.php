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

/* ---- Deema widget (cart + checkout) ---------------------------------------- */

/**
 * Customizer fields for the widget. The key is Deema's *public* widget key
 * (safe in page source); it is entered in the Customizer so it never lives in
 * the code. Leave it empty and no widget is shown.
 *
 * @param WP_Customize_Manager $wp_customize Customizer manager.
 */
function prime_deema_customize( $wp_customize ) {
	$wp_customize->add_section(
		'prime_deema',
		array(
			'title'       => __( 'Deema widget', 'prime-printing' ),
			'description' => __( 'Shows the Deema instalments card on the cart and checkout. Paste the public Widget Key from the Deema merchant portal. Never paste the secret API key here.', 'prime-printing' ),
			'panel'       => 'prime_panel',
		)
	);

	$wp_customize->add_setting( 'prime_deema_widget_key', array( 'default' => '', 'sanitize_callback' => 'sanitize_text_field' ) );
	$wp_customize->add_control(
		'prime_deema_widget_key',
		array(
			'label'   => __( 'Widget Key (public)', 'prime-printing' ),
			'section' => 'prime_deema',
			'type'    => 'text',
		)
	);

	$wp_customize->add_setting( 'prime_deema_widget_key_confirmed', array( 'default' => false, 'sanitize_callback' => 'rest_sanitize_boolean' ) );
	$wp_customize->add_control(
		'prime_deema_widget_key_confirmed',
		array(
			'label'       => __( 'Deema issued this key as the Widget Key', 'prime-printing' ),
			'description' => __( 'Only needed if the key starts with sk_. It will be visible in the page source of the cart and checkout.', 'prime-printing' ),
			'section'     => 'prime_deema',
			'type'        => 'checkbox',
		)
	);

	$wp_customize->add_setting( 'prime_deema_widget_env', array( 'default' => 'live', 'sanitize_callback' => static function ( $v ) { return 'sandbox' === $v ? 'sandbox' : 'live'; } ) );
	$wp_customize->add_control(
		'prime_deema_widget_env',
		array(
			'label'   => __( 'Environment', 'prime-printing' ),
			'section' => 'prime_deema',
			'type'    => 'select',
			'choices' => array(
				'live'    => __( 'Live', 'prime-printing' ),
				'sandbox' => __( 'Sandbox (testing)', 'prime-printing' ),
			),
		)
	);
}
add_action( 'customize_register', 'prime_deema_customize' );

/**
 * Whether the widget should render: a key is set and the store is in KWD.
 *
 * @return bool
 */
function prime_deema_widget_enabled() {
	$key = trim( (string) get_theme_mod( 'prime_deema_widget_key', '' ) );

	if ( '' === $key ) {
		return false;
	}

	// A key that looks secret (sk_…) is printed into a public page, so it is
	// refused unless the owner has ticked the box confirming Deema issued it as
	// the Widget Key.
	if ( 0 === stripos( $key, 'sk_' ) && ! get_theme_mod( 'prime_deema_widget_key_confirmed', false ) ) {
		return false;
	}

	return 'KWD' === get_woocommerce_currency();
}

/**
 * The <deema-widget> element for an amount.
 *
 * @param float $amount Amount in KWD.
 * @return string
 */
function prime_deema_widget_markup( $amount ) {
	if ( ! prime_deema_widget_enabled() || $amount <= 0 ) {
		return '';
	}

	return sprintf(
		'<div class="prime-deema-widget"><deema-widget amount="%1$s" currency="KWD"></deema-widget></div>',
		esc_attr( number_format( (float) $amount, 3, '.', '' ) )
	);
}

/**
 * Load Deema's script on the cart and checkout pages only.
 */
function prime_deema_widget_script() {
	if ( ! prime_deema_widget_enabled() || ! ( is_cart() || is_checkout() ) ) {
		return;
	}

	$host = 'sandbox' === get_theme_mod( 'prime_deema_widget_env', 'live' ) ? 'https://sandbox-widget.deema.me' : 'https://widget.deema.me';
	?>
	<script>var deemaWidgetConfiguration = { publicKey: <?php echo wp_json_encode( trim( get_theme_mod( 'prime_deema_widget_key', '' ) ) ); ?> };</script>
	<script src="<?php echo esc_url( $host ); ?>" async></script>
	<?php
}
add_action( 'wp_footer', 'prime_deema_widget_script', 20 );

/**
 * Cart: under the totals.
 */
function prime_deema_widget_cart() {
	if ( WC()->cart ) {
		echo prime_deema_widget_markup( (float) WC()->cart->get_total( 'edit' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in prime_deema_widget_markup().
	}
}
add_action( 'woocommerce_after_cart_totals', 'prime_deema_widget_cart' );
