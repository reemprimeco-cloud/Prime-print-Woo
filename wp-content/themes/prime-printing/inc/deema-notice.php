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
	if ( get_transient( 'prime_deema_unavailable' ) ) {
		return false;
	}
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

/* ---- Diagnostics: Deema's real API reply ------------------------------------ */

/**
 * Write every call the Deema plugin makes to deema.me into the PHP error log,
 * with Deema's actual reply. The plugin swaps that reply for a generic
 * message at checkout, so without this the real reason ("activate your
 * account", "credit limit", 401, …) is invisible.
 *
 * Never logged: the API key. Only the auth scheme, the key's length and its
 * environment prefix (sk_live / sk_test), which is enough to spot a pasted
 * space or a sandbox/live mismatch. The request body is reduced to its field
 * names plus amount and currency, so no customer details reach the log.
 *
 * @param array|WP_Error $response HTTP response.
 * @param string         $context  Always 'response'.
 * @param string         $class    Transport class.
 * @param array          $args     Request arguments.
 * @param string         $url      Request URL.
 */
function prime_deema_log_api_call( $response, $context, $class, $args, $url ) {
	if ( false === stripos( (string) wp_parse_url( $url, PHP_URL_HOST ), 'deema.me' ) ) {
		return;
	}

	$method = isset( $args['method'] ) ? $args['method'] : 'GET';
	$where  = wp_parse_url( $url, PHP_URL_HOST ) . wp_parse_url( $url, PHP_URL_PATH );

	// Auth header, described without its value.
	$auth = '';
	if ( ! empty( $args['headers'] ) && is_array( $args['headers'] ) ) {
		foreach ( $args['headers'] as $name => $value ) {
			if ( 'authorization' === strtolower( $name ) ) {
				$value  = (string) $value;
				$parts  = explode( ' ', trim( $value ), 2 );
				$token  = count( $parts ) > 1 ? $parts[1] : $parts[0];
				$auth   = sprintf(
					' auth[scheme=%s len=%d prefix=%s ws=%s]',
					count( $parts ) > 1 ? $parts[0] : 'none',
					strlen( $token ),
					preg_match( '/^(sk|pk)_(live|test)/i', $token, $m ) ? strtolower( $m[0] ) : 'other',
					preg_match( '/\s/', $token ) || $value !== trim( $value ) ? 'yes' : 'no'
				);
			}
		}
	}

	// Request body: field names only, plus amount and currency.
	$sent = '';
	if ( ! empty( $args['body'] ) ) {
		$body = is_string( $args['body'] ) ? json_decode( $args['body'], true ) : $args['body'];
		if ( is_array( $body ) ) {
			$sent = sprintf(
				' sent[fields=%s amount=%s currency=%s]',
				implode( ',', array_keys( $body ) ),
				isset( $body['amount'] ) ? wp_json_encode( $body['amount'] ) : '-',
				isset( $body['currency_code'] ) ? $body['currency_code'] : ( isset( $body['currency'] ) ? $body['currency'] : '-' )
			);
		}
	}

	if ( is_wp_error( $response ) ) {
		prime_deema_log( sprintf( '%s %s%s%s -> WP_Error: %s', $method, $where, $auth, $sent, $response->get_error_message() ) );
		return;
	}

	$code = (int) wp_remote_retrieve_response_code( $response );
	if ( $code >= 200 && $code < 300 ) {
		return;
	}
	$body = (string) wp_remote_retrieve_body( $response );

	prime_deema_log(
		sprintf(
			'%s %s%s%s -> HTTP %s: %s',
			$method,
			$where,
			$auth,
			$sent,
			$code,
			substr( preg_replace( '/\s+/', ' ', $body ), 0, 600 )
		)
	);

	prime_deema_handle_failure( $code, $body );
}
add_action( 'http_api_debug', 'prime_deema_log_api_call', 10, 5 );

/**
 * Write one line where this host's PHP log captures it
 * (error_log() output does not show up there; trigger_error() does).
 *
 * @param string $line Message.
 */
function prime_deema_log( $line ) {
	trigger_error( '[prime-deema] ' . $line, E_USER_WARNING ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_trigger_error
}

/* ---- Deema unavailable: tell the customer, then hide Deema for a while ------- */

/**
 * React to a failed Deema API call.
 *
 * - Shows the customer a clear message instead of WooCommerce's generic
 *   "There was an error processing your order…".
 * - When the failure is about the merchant account itself (not activated,
 *   unauthorised, daily limit reached), hides Deema at checkout for 30
 *   minutes so other customers don't run into the same wall. It comes back
 *   on its own once Deema works again.
 *
 * @param int    $code HTTP status.
 * @param string $body Response body.
 */
function prime_deema_handle_failure( $code, $body ) {
	$account_level = 401 === $code || 403 === $code
		|| false !== stripos( $body, 'activate your account' )
		|| false !== stripos( $body, 'maximum daily limit' );

	if ( $account_level ) {
		set_transient( 'prime_deema_unavailable', 1, 30 * MINUTE_IN_SECONDS );
	}

	static $notified = false;
	if ( ! $notified && function_exists( 'wc_add_notice' ) && wp_doing_ajax() ) {
		$notified = true;
		if ( false !== stripos( $body, 'credit limit' ) ) {
			$msg = __( 'This order amount is outside the range Deema allows. Please choose another payment method, such as KNET or card.', 'prime-printing' );
		} elseif ( false !== stripos( $body, 'not able to procced' ) || false !== stripos( $body, 'not able to proceed' ) ) {
			$msg = __( 'Deema could not approve this order for your account. Please choose another payment method, such as KNET or card.', 'prime-printing' );
		} else {
			$msg = __( 'Deema is not available right now, so your order was not placed. Please choose KNET or card and try again.', 'prime-printing' );
		}
		wc_add_notice( $msg, 'error' );
	}
}

/**
 * Hide Deema while it is known to be unavailable.
 *
 * @param array $gateways Available gateways.
 * @return array
 */
function prime_deema_hide_when_unavailable( $gateways ) {
	if ( is_admin() && ! wp_doing_ajax() ) {
		return $gateways;
	}
	if ( get_transient( 'prime_deema_unavailable' ) ) {
		foreach ( array_keys( $gateways ) as $id ) {
			if ( false !== stripos( $id, 'deema' ) ) {
				unset( $gateways[ $id ] );
			}
		}
	}
	return $gateways;
}
add_filter( 'woocommerce_available_payment_gateways', 'prime_deema_hide_when_unavailable', 50 );
