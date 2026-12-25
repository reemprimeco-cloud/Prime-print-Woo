import { lazy, Suspense } from 'react';
import { connected } from '../shared/api';
import { useLang } from '../shared/i18n';

// Fetched after the page: if it cannot be loaded, the page simply has no reviews on it.
const None = () => null;
const load = () => import('../shared/reviews/ReviewsPublic');
const Home = lazy<(p: { locale: 'ar' | 'en' }) => JSX.Element | null>(() => load().then(m => ({ default: m.TestimonialsSection }), () => ({ default: None })));
const Product = lazy<(p: { locale: 'ar' | 'en'; productSlug: string }) => JSX.Element | null>(() => load().then(m => ({ default: m.ProductReviews }), () => ({ default: None })));

export function HomeReviews() { const { lang } = useLang(); return connected ? <Suspense fallback={null}><Home locale={lang} /></Suspense> : null; }
export function ProductReviews({ slug }: { slug: string }) { const { lang } = useLang(); return connected ? <Suspense fallback={null}><Product locale={lang} productSlug={slug} /></Suspense> : null; }
