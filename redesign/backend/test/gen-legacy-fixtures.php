<?php
// Runs the LIVE theme's own calculator functions (read-only) and writes their results as golden data.
// Usage: php test/gen-legacy-fixtures.php > test/fixtures/legacy-calculators.json
define('ABSPATH', '/');
function add_action() {} function add_filter() {} function add_shortcode() {} function register_post_status() {}
function __($s) { return $s; } function _x($s) { return $s; } function esc_html__($s) { return $s; } function esc_html_e($s) { echo $s; }
$inc = dirname(__DIR__, 3) . '/wp-content/themes/prime-printing/inc/';
foreach (['paper-sticker-calculator.php', 'pp-sticker-calculator.php', 'uv-dtf-calculator.php'] as $f) require $inc . $f;

$sizes = [[0.1,0.1],[1,1],[2,2],[3,5],[5,5],[7.5,4.2],[10,10],[12.5,8],[15,20],[25,60],[26,62],[26.1,10],[40,30],[80,30],[82,32],[82.1,5],[60,10],[60.4,5],[61,5]];
$qtys  = [1,2,5,10,25,50,100,250,500,999,1000,1001,5000,20000];
$out = ['paper' => [], 'pp' => [], 'uvdtf' => []];
foreach ($sizes as [$w,$h]) foreach ($qtys as $q) {
  foreach ([false, true] as $lam) {
    $out['paper'][] = ['w'=>$w,'h'=>$h,'qty'=>$q,'lam'=>$lam,'r'=>prime_paper_sticker_price($w,$h,$q,$lam)];
    $out['pp'][]    = ['w'=>$w,'h'=>$h,'qty'=>$q,'lam'=>$lam,'r'=>prime_pp_sticker_price($w,$h,$q,$lam)];
    $out['uvdtf'][] = ['w'=>$w,'h'=>$h,'qty'=>$q,'cut'=>$lam,'r'=>prime_uv_dtf_price($w,$h,$q,$lam)];
  }
}
echo json_encode($out);
