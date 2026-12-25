import { useEffect, useRef, useState } from "react";
import { Arrow, RatingBadge, ReviewCard, Stars } from "./ReviewBits";
import { reviewStrings } from "./reviews.i18n";
import { reviewsApi, type Locale, type PublicReview, type ReviewSummary } from "./reviewsApi";

const dirOf = (locale: Locale) => (locale === "ar" ? "rtl" : "ltr");

/**
 * Homepage section, same pattern as "Best sellers": heading, link, scrolling row, prev/next.
 * Shows the reviews the owner put on the homepage; with none chosen, the newest approved ones with a comment, from `minCount` of them.
 */
export function TestimonialsSection({ locale, minCount = 3, reviewsHref = "#/reviews" }: { locale: Locale; minCount?: number; reviewsHref?: string }) {
  const t = reviewStrings[locale];
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const track = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let data = await reviewsApi.list({ featured: true, limit: 12 });
      let shown = data.items; // chosen by the owner: shown from the first one, with or without a comment
      if (shown.length === 0) {
        data = await reviewsApi.list({ limit: 12 });
        shown = data.items.filter((review) => review.comment);
        if (shown.length < minCount) shown = [];
      }
      if (cancelled) return;
      setReviews(shown);
      setSummary(data.summary);
    })().catch(() => undefined); // the homepage never breaks because of this section
    return () => {
      cancelled = true;
    };
  }, [minCount]);

  const updateEdges = () => {
    const el = track.current;
    if (!el) return;
    const position = Math.abs(el.scrollLeft);
    setEdges({ start: position < 4, end: position + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(updateEdges, [reviews]);

  const scroll = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const sign = locale === "ar" ? -1 : 1;
    el.scrollBy({ left: direction * sign * Math.max(el.clientWidth * 0.8, 280), behavior: "smooth" });
  };

  if (!summary || reviews.length === 0) return null;

  return (
    <section className="pr-root pr-section" dir={dirOf(locale)} aria-labelledby="pr-testimonials-title">
      <div className="pr-section__head">
        <div>
          <h2 className="pr-h2" id="pr-testimonials-title">
            {t.sectionTitle}
          </h2>
          <RatingBadge average={summary.average} count={summary.count} locale={locale} />
        </div>
        <a className="pr-link" href={reviewsHref}>
          {t.seeAll} <Arrow />
        </a>
      </div>

      <div className="pr-track" ref={track} onScroll={updateEdges} tabIndex={0} role="region" aria-label={t.sectionTitle}>
        {reviews.map((review) => (
          <div className="pr-track__item" key={review.id}>
            <ReviewCard review={review} locale={locale} clamp />
          </div>
        ))}
      </div>

      <div className="pr-nav" hidden={edges.start && edges.end}>
        <button type="button" className="pr-nav__btn" onClick={() => scroll(-1)} disabled={edges.start} aria-label={t.previous}>
          <Arrow flip />
        </button>
        <button type="button" className="pr-nav__btn" onClick={() => scroll(1)} disabled={edges.end} aria-label={t.next}>
          <Arrow />
        </button>
      </div>
    </section>
  );
}

/** Product page block: rating summary + the latest reviews of this product. Renders nothing when there are none. */
export function ProductReviews({ productSlug, locale, limit = 3 }: { productSlug: string; locale: Locale; limit?: number }) {
  const t = reviewStrings[locale];
  const [data, setData] = useState<{ items: PublicReview[]; summary: ReviewSummary } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    reviewsApi
      .list({ product: productSlug, limit })
      .then((result) => !cancelled && setData(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [productSlug, limit]);

  if (!data || data.summary.count === 0) return null;

  return (
    <section className="pr-root pr-product" dir={dirOf(locale)} aria-labelledby="pr-product-title">
      <div className="pr-section__head">
        <div>
          <h2 className="pr-h3" id="pr-product-title">
            {t.productTitle}
          </h2>
          <RatingBadge average={data.summary.average} count={data.summary.count} locale={locale} />
        </div>
        <a className="pr-link" href="#/reviews">
          {t.seeAll} <Arrow />
        </a>
      </div>
      <div className="pr-grid">
        {data.items.map((review) => (
          <ReviewCard key={review.id} review={review} locale={locale} />
        ))}
      </div>
    </section>
  );
}

const PAGE_SIZE = 12;

/** Route: #/reviews — rating summary, star filter, all published reviews. */
export function ReviewsPage({ locale }: { locale: Locale }) {
  const t = reviewStrings[locale];
  const [filter, setFilter] = useState(0);
  const [items, setItems] = useState<PublicReview[]>([]);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = (rating: number, offset: number) => {
    setLoading(true);
    setFailed(false);
    reviewsApi
      .list({ rating: rating || undefined, limit: PAGE_SIZE, offset })
      .then((data) => {
        setItems((current) => (offset === 0 ? data.items : [...current, ...data.items]));
        setSummary(data.summary);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };

  useEffect(() => load(filter, 0), [filter]);

  const total = summary ? (filter ? summary.distribution[filter as 1 | 2 | 3 | 4 | 5] : summary.count) : 0;

  return (
    <section className="pr-root pr-page" dir={dirOf(locale)}>
      <header className="pr-page__head">
        <h1 className="pr-h1 pr-h1--light">{t.pageTitle}</h1>
        <p className="pr-lead">{t.pageIntro}</p>
      </header>

      {summary && summary.count > 0 ? (
        <div className="pr-summary">
          <div className="pr-summary__score">
            <bdi className="pr-summary__num">{summary.average.toFixed(1)}</bdi>
            <Stars value={summary.average} size={22} locale={locale} />
            <span className="pr-muted">{t.reviewsCount(summary.count)}</span>
          </div>
          <ul className="pr-summary__bars">
            {([5, 4, 3, 2, 1] as const).map((n) => {
              const share = summary.count ? Math.round((summary.distribution[n] / summary.count) * 100) : 0;
              return (
                <li key={n}>
                  <span className="pr-summary__label">
                    <bdi>{n}</bdi>
                    <svg width="12" height="12" viewBox="0 0 24 24" className="pr-star pr-star--on" aria-hidden="true">
                      <path d="M12 2.6l2.83 5.9 6.47.86-4.72 4.52 1.17 6.42L12 17.2l-5.75 3.1 1.17-6.42L2.7 9.36l6.47-.86L12 2.6z" />
                    </svg>
                  </span>
                  <span className="pr-bar" aria-hidden="true">
                    <span style={{ inlineSize: `${share}%` }} />
                  </span>
                  <bdi className="pr-summary__pct">{share}%</bdi>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="pr-filters" role="group" aria-label={t.pageTitle}>
        {[0, 5, 4, 3, 2, 1].map((n) => (
          <button key={n} type="button" className="pr-chip" aria-pressed={filter === n} onClick={() => setFilter(n)}>
            {n === 0 ? t.filterAll : t.stars(n)}
          </button>
        ))}
      </div>

      <div className="pr-grid" aria-busy={loading}>
        {items.map((review) => (
          <ReviewCard key={review.id} review={review} locale={locale} />
        ))}
      </div>

      {!loading && items.length === 0 ? <p className="pr-empty">{failed ? t.errGeneric : t.empty}</p> : null}
      {loading && items.length === 0 ? <p className="pr-empty">{t.loading}</p> : null}

      {items.length > 0 && items.length < total ? (
        <div className="pr-more">
          <button type="button" className="pr-btn" onClick={() => load(filter, items.length)} disabled={loading}>
            {loading ? t.loading : t.loadMore}
          </button>
        </div>
      ) : null}
    </section>
  );
}
