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

	prime_deema_log(
		sprintf(
			'%s %s%s%s -> HTTP %s: %s',
			$method,
			$where,
			$auth,
			$sent,
			wp_remote_retrieve_response_code( $response ),
			substr( preg_replace( '/\s+/', ' ', (string) wp_remote_retrieve_body( $response ) ), 0, 600 )
		)
	);
}
add_action( 'http_api_debug', 'prime_deema_log_api_call', 10, 5 );

/**
 * Write one diagnostics line where this host's PHP log captures it
 * (error_log() output does not show up there; trigger_error() does).
 *
 * @param string $line Message.
 */
function prime_deema_log( $line ) {
	trigger_error( '[prime-deema] ' . $line, E_USER_WARNING ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_trigger_error
}

/**
 * Find who raises "We are unable to process this request online": when that
 * checkout error is added, log the plugin/theme files on the call stack.
 *
 * @param string $message Notice text.
 * @return string Unchanged.
 */
function prime_deema_trace_checkout_error( $message ) {
	if ( false !== stripos( wp_strip_all_tags( (string) $message ), 'unable to process this request online' ) ) {
		$files = array();
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 25 ) as $frame ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace
			if ( ! empty( $frame['file'] ) && false === strpos( $frame['file'], 'deema-notice.php' ) && preg_match( '#/plugins/(.+)$#', $frame['file'], $m ) ) {
				$files[] = $m[1] . ':' . $frame['line'] . ' ' . ( isset( $frame['class'] ) ? $frame['class'] . '::' : '' ) . ( isset( $frame['function'] ) ? $frame['function'] : '' );
			}
		}
		$method = isset( $_POST['payment_method'] ) ? sanitize_key( wp_unslash( $_POST['payment_method'] ) ) : '-'; // phpcs:ignore WordPress.Security.NonceVerification.Missing
		prime_deema_log( 'checkout error raised (payment_method=' . $method . ') from: ' . implode( ' <- ', array_slice( array_unique( $files ), 0, 10 ) ) );
		prime_deema_log( 'after_validation hooks now: ' . prime_deema_describe_hook( 'woocommerce_after_checkout_validation' ) );
	}

	return $message;
}
add_filter( 'woocommerce_add_error', 'prime_deema_trace_checkout_error' );

/**
 * Checkout stage markers (Deema diagnostics): which stage is reached before
 * the error, so a validation-time block can be told from a payment-time one.
 */
function prime_deema_stage_markers() {
	$describe = static function ( $hook ) {
		global $wp_filter;
		$out = array();
		if ( isset( $wp_filter[ $hook ] ) ) {
			foreach ( $wp_filter[ $hook ]->callbacks as $prio => $cbs ) {
				foreach ( $cbs as $cb ) {
					$f = $cb['function'];
					if ( is_array( $f ) ) {
						$out[] = $prio . ':' . ( is_object( $f[0] ) ? get_class( $f[0] ) : $f[0] ) . '::' . $f[1];
					} elseif ( is_string( $f ) ) {
						$out[] = $prio . ':' . $f;
					} else {
						$out[] = $prio . ':closure';
					}
				}
			}
		}
		return implode( ', ', $out );
	};

	add_action(
		'woocommerce_before_checkout_process',
		static function () use ( $describe ) {
			prime_deema_log( 'stage: before_checkout_process | checkout_process hooks: ' . $describe( 'woocommerce_checkout_process' ) . ' | after_validation hooks: ' . $describe( 'woocommerce_after_checkout_validation' ) );
		},
		1
	);
	add_action( 'woocommerce_checkout_process', static function () { prime_deema_log( 'stage: checkout_process (start)' ); }, 1 );
	add_action( 'woocommerce_after_checkout_validation', static function ( $data, $errors ) { prime_deema_log( 'stage: after_validation, errors=' . implode( ' | ', $errors->get_error_messages() ) ); }, 9999, 2 );
	add_action( 'woocommerce_checkout_order_created', static function ( $order ) { prime_deema_log( 'stage: order_created #' . $order->get_id() ); }, 1 );
	add_action( 'woocommerce_checkout_order_processed', static function ( $id, $posted, $order ) use ( $describe ) { prime_deema_log( 'stage: order_processed #' . $id . ' (next: gateway process_payment) | order_processed hooks: ' . $describe( 'woocommerce_checkout_order_processed' ) ); }, 9999, 3 );
}
add_action( 'woocommerce_init', 'prime_deema_stage_markers' );

/**
 * Describe the callbacks on a hook, with the file each one lives in.
 *
 * @param string $hook Hook name.
 * @return string
 */
function prime_deema_describe_hook( $hook ) {
	global $wp_filter;
	$out = array();
	if ( ! isset( $wp_filter[ $hook ] ) ) {
		return '';
	}
	foreach ( $wp_filter[ $hook ]->callbacks as $prio => $cbs ) {
		foreach ( $cbs as $cb ) {
			$f    = $cb['function'];
			$name = 'closure';
			$file = '';
			try {
				if ( is_array( $f ) ) {
					$name = ( is_object( $f[0] ) ? get_class( $f[0] ) : $f[0] ) . '::' . $f[1];
					$r    = new ReflectionMethod( $f[0], $f[1] );
				} else {
					if ( is_string( $f ) ) {
						$name = $f;
					}
					$r = new ReflectionFunction( $f );
				}
				$file = preg_replace( '#^.*/(plugins|themes|mu-plugins)/#', '$1/', (string) $r->getFileName() ) . ':' . $r->getStartLine();
			} catch ( Exception $e ) {
				$file = '?';
			}
			$out[] = $prio . ':' . $name . '@' . $file;
		}
	}
	return implode( ', ', $out );
}

add_action(
	'woocommerce_after_checkout_validation',
	static function ( $data, $errors ) {
		prime_deema_log( 'stage: after_validation@MAX codes=' . implode( ',', $errors->get_error_codes() ) . ' msgs=' . implode( ' | ', $errors->get_error_messages() ) );
	},
	PHP_INT_MAX,
	2
);
