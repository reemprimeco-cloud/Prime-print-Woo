import { useEffect, useRef, useState } from 'react';
import { Crosshair, MapPin, X } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { publicConfig } from '../shared/config';

export type Pin = { lat: number; lng: number };
const KUWAIT: Pin = { lat: 29.3375, lng: 47.9825 };
const BOX = { south: 28.4, west: 46.4, north: 30.2, east: 48.8 };
const inKuwait = (p: Pin) => p.lat >= BOX.south && p.lat <= BOX.north && p.lng >= BOX.west && p.lng <= BOX.east;
const round = (p: Pin): Pin => ({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 });
export const mapsUrl = (p: Pin) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
const PIN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 32" width="34" height="44"><path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 32 12 32s12-11.2 12-20.1C24 5.3 18.6 0 12 0z" fill="#0B1F3A"/><circle cx="12" cy="12" r="4.6" fill="#fff"/></svg>';

/** One map engine behind the component: Google Maps when the shop saved a browser key, otherwise Leaflet with OpenStreetMap tiles. */
type Engine = { show(p: Pin, zoom?: number): void; clear(): void; zoom(): number; destroy(): void; /** the GPS accuracy around the pin (null hides it) */ accuracy(p: Pin | null, metres?: number): void };
type Hooks = { onPick: (p: Pin) => void; label: string };

/* eslint-disable @typescript-eslint/no-explicit-any */
let googleLoad: Promise<any> | null = null;
function loadGoogle(key: string, lang: string): Promise<any> {
  const w = window as any;
  if (w.google?.maps?.Map) return Promise.resolve(w.google.maps);
  googleLoad ??= new Promise((resolve, reject) => {
    const cb = '__primeMapsReady';
    w[cb] = () => resolve(w.google.maps);
    w.gm_authFailure = () => { googleLoad = null; reject(new Error('Google Maps refused the key')); window.dispatchEvent(new Event('prime-maps-auth')); };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&language=${lang}&region=KW&callback=${cb}`;
    s.async = true;
    s.onerror = () => { googleLoad = null; reject(new Error('Google Maps did not load')); };
    document.head.appendChild(s);
  });
  return googleLoad;
}

async function googleEngine(el: HTMLElement, key: string, lang: string, start: Pin | undefined, h: Hooks): Promise<Engine> {
  const g = await loadGoogle(key, lang);
  const map = new g.Map(el, {
    center: start ?? KUWAIT, zoom: start ? 17 : 11, clickableIcons: false, streetViewControl: false, fullscreenControl: false, gestureHandling: 'cooperative',
    mapTypeControl: true, mapTypeControlOptions: { style: g.MapTypeControlStyle.HORIZONTAL_BAR, mapTypeIds: ['roadmap', 'hybrid'] },
    restriction: { latLngBounds: BOX, strictBounds: false },
  });
  let marker: any = null;
  const icon = { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(PIN_SVG)}`, scaledSize: new g.Size(34, 44), anchor: new g.Point(17, 44) };
  const show = (p: Pin, zoom?: number) => {
    if (!marker) {
      marker = new g.Marker({ map, position: p, draggable: true, icon, title: h.label });
      marker.addListener('dragend', () => { const ll = marker.getPosition(); h.onPick(round({ lat: ll.lat(), lng: ll.lng() })); });
    } else marker.setPosition(p);
    if (zoom) { map.setZoom(zoom); map.setCenter(p); } else map.panTo(p);
  };
  map.addListener('click', (e: any) => { if (!e.latLng) return; const p = round({ lat: e.latLng.lat(), lng: e.latLng.lng() }); if (inKuwait(p)) h.onPick(p); });
  if (start) show(start);
  let ring: any = null;
  const accuracy = (p: Pin | null, metres = 0) => {
    if (!p) { ring?.setMap(null); ring = null; return; }
    ring ??= new g.Circle({ map, strokeColor: '#3B82F6', strokeOpacity: .9, strokeWeight: 2, fillColor: '#3B82F6', fillOpacity: .14, clickable: false });
    ring.setCenter(p); ring.setRadius(metres);
  };
  return { show, accuracy, clear: () => { marker?.setMap(null); marker = null; accuracy(null); }, zoom: () => map.getZoom() ?? 11, destroy: () => { marker?.setMap(null); ring?.setMap(null); g.event.clearInstanceListeners(map); } };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

async function leafletEngine(el: HTMLElement, start: Pin | undefined, h: Hooks): Promise<Engine> {
  const [l] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  const map = l.map(el, { maxBounds: [[BOX.south, BOX.west], [BOX.north, BOX.east]], maxBoundsViscosity: 0.8, minZoom: 8 });
  l.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  map.setView(start ? [start.lat, start.lng] : [KUWAIT.lat, KUWAIT.lng], start ? 17 : 11);
  let marker: import('leaflet').Marker | null = null;
  const icon = l.divIcon({ className: 'pin-ico', html: PIN_SVG, iconSize: [34, 44], iconAnchor: [17, 44] });
  const show = (p: Pin, zoom?: number) => {
    if (!marker) {
      marker = l.marker([p.lat, p.lng], { icon, draggable: true, keyboard: true, title: h.label }).addTo(map);
      marker.on('dragend', () => { const ll = marker!.getLatLng(); h.onPick(round({ lat: ll.lat, lng: ll.lng })); });
    } else marker.setLatLng([p.lat, p.lng]);
    if (zoom) map.setView([p.lat, p.lng], zoom); else map.panTo([p.lat, p.lng]);
  };
  map.on('click', e => { const p = round({ lat: e.latlng.lat, lng: e.latlng.lng }); if (inKuwait(p)) h.onPick(p); });
  if (start) show(start);
  let ring: import('leaflet').Circle | null = null;
  const accuracy = (p: Pin | null, metres = 0) => {
    if (!p) { ring?.remove(); ring = null; return; }
    if (!ring) ring = l.circle([p.lat, p.lng], { radius: metres, color: '#3B82F6', weight: 2, dashArray: '6 6', fillColor: '#3B82F6', fillOpacity: .14, interactive: false }).addTo(map);
    else { ring.setLatLng([p.lat, p.lng]); ring.setRadius(metres); }
  };
  return { show, accuracy, clear: () => { marker?.remove(); marker = null; accuracy(null); }, zoom: () => map.getZoom(), destroy: () => map.remove() };
}

/**
 * "Pin your location" for a delivery address: the customer uses the phone's location or taps / drags the pin on the map.
 * The map loads only when this part of the page is near the screen. The shop gets a Google Maps link to the pin.
 */
export default function LocationPin({ value, onChange }: { value?: Pin; onChange: (p: Pin | undefined) => void }) {
  const { t, lang } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const change = useRef(onChange); change.current = onChange;
  const current = useRef(value); current.current = value;
  const [ready, setReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [msg, setMsg] = useState('');
  const [fix, setFix] = useState<{ p: Pin; metres: number } | null>(null);   // the last location from the phone

  useEffect(() => {
    let off = false;
    const el = box.current; if (!el) return;
    const hooks: Hooks = { onPick: p => change.current(p), label: t('Delivery location', 'موقع التوصيل') };
    const mount = (e: Engine) => { if (off) { e.destroy(); return; } engine.current?.destroy(); engine.current = e; setReady(true); };
    const free = () => { el.innerHTML = ''; return leafletEngine(el, current.current, hooks).then(mount); };
    const start = async () => {
      const key = (await publicConfig()).googleMapsKey;
      if (off) return;
      if (key) { try { mount(await googleEngine(el, key, lang, current.current, hooks)); return; } catch { /* the free map instead */ } }
      await free();
    };
    const onAuth = () => { if (!off) void free(); };   // Google refused the key after loading: switch to the free map
    window.addEventListener('prime-maps-auth', onAuth);
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      void start().catch(() => setMsg(t('The map could not load. You can still type the address.', 'تعذّر تحميل الخريطة. يمكنك كتابة العنوان فقط.')));
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { off = true; io.disconnect(); window.removeEventListener('prime-maps-auth', onAuth); engine.current?.destroy(); engine.current = null; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // follow the value (a picked pin, a cleared pin)
  useEffect(() => {
    const e = engine.current; if (!ready || !e) return;
    if (value) e.show(value, e.zoom() < 15 ? (fix ? (fix.metres > 300 ? 15 : 16) : 17) : undefined); else e.clear();
    // the accuracy ring shows only while the pin is where the phone put it
    e.accuracy(value && fix && fix.p.lat === value.lat && fix.p.lng === value.lng ? fix.p : null, Math.max(40, Math.min(fix?.metres ?? 0, 1500)));
  }, [ready, value?.lat, value?.lng, fix]);   // eslint-disable-line react-hooks/exhaustive-deps

  const locate = () => {
    if (!navigator.geolocation) { setMsg(t('This device cannot share its location. Tap the map to drop the pin.', 'هذا الجهاز لا يشارك موقعه. اضغط على الخريطة لوضع الدبوس.')); return; }
    setLocating(true); setMsg('');
    navigator.geolocation.getCurrentPosition(pos => {
      setLocating(false);
      const p = round({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      if (!inKuwait(p)) { setMsg(t('Your location looks outside Kuwait. Tap the map to drop the pin.', 'موقعك يبدو خارج الكويت. اضغط على الخريطة لوضع الدبوس.')); return; }
      setFix({ p, metres: pos.coords.accuracy });
      change.current(p);
      if (pos.coords.accuracy > 150) setMsg(t('Location is approximate. Drag the pin to your door.', 'الموقع تقريبي. اسحب الدبوس إلى باب منزلك.'));
    }, err => {
      setLocating(false);
      setMsg(err.code === err.PERMISSION_DENIED ? t('Location is off for this site. Tap the map to drop the pin.', 'الموقع غير مسموح لهذا الموقع. اضغط على الخريطة لوضع الدبوس.') : t('Could not find your location. Tap the map to drop the pin.', 'تعذّر تحديد موقعك. اضغط على الخريطة لوضع الدبوس.'));
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };

  return (
    <div className="pin">
      <div className="pin-h">
        <span className="pin-t"><MapPin size={17} />{t('Pin your location', 'حدّد موقعك على الخريطة')} <small className="muted">{t('optional, helps the driver', 'اختياري، يساعد المندوب')}</small></span>
        <button type="button" className="btn ghost sm" onClick={locate} disabled={locating}><Crosshair size={15} />{locating ? t('Finding you…', 'جارٍ تحديد موقعك…') : t('Use my location', 'استخدم موقعي')}</button>
      </div>
      {value && <p className="pin-hint">{t('You can continue with this location, or drag the pin for a more exact spot.', 'يمكنك المتابعة بهذا الموقع، أو اسحب الدبوس لتحديد المكان بدقة أكبر.')}</p>}
      <div ref={box} className="pin-map" role="application" aria-label={t('Map: tap to drop the delivery pin, drag it to adjust', 'خريطة: اضغط لوضع دبوس التوصيل واسحبه للتعديل')} />
      {msg && <p className="xsmall warn-t" role="status">{msg}</p>}
      {value ? (
        <p className="pin-ok xsmall"><span>{t('Pin set.', 'تم تحديد الموقع.')}</span>
          <a href={mapsUrl(value)} target="_blank" rel="noreferrer">{t('Check in Google Maps', 'تحقق في خرائط جوجل')}</a>
          <button type="button" className="linkbtn" onClick={() => onChange(undefined)}><X size={13} />{t('Remove pin', 'إزالة الدبوس')}</button></p>
      ) : <p className="muted xsmall">{t('Tap the map where we should deliver, or use your location.', 'اضغط على الخريطة في مكان التوصيل، أو استخدم موقعك.')}</p>}
    </div>
  );
}
