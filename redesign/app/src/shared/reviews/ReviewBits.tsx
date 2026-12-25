import { useState, type KeyboardEvent } from "react";
import "./reviews.css";
import { formatReviewDate, reviewStrings } from "./reviews.i18n";
import type { Locale, PublicReview, ReviewTag } from "./reviewsApi";

const STAR_PATH =
  "M12 2.6l2.83 5.9 6.47.86-4.72 4.52 1.17 6.42L12 17.2l-5.75 3.1 1.17-6.42L2.7 9.36l6.47-.86L12 2.6z";

function Star({ filled, size }: { filled: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={filled ? "pr-star pr-star--on" : "pr-star"}>
      <path d={STAR_PATH} />
    </svg>
  );
}

/** Read-only star row. */
export function Stars({ value, size = 18, locale }: { value: number; size?: number; locale: Locale }) {
  const rounded = Math.round(value);
  return (
    <span className="pr-stars" role="img" aria-label={reviewStrings[locale].ratingAria(value)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} filled={n <= rounded} size={size} />
      ))}
    </span>
  );
}

/** Star rating input: a radio group that works with mouse, touch and arrow keys. */
export function StarInput({
  value,
  onChange,
  locale,
  labelId,
}: {
  value: number;
  onChange: (value: number) => void;
  locale: Locale;
  labelId: string;
}) {
  const t = reviewStrings[locale];
  const [hover, setHover] = useState(0);
  const shown = hover || value;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = locale === "ar" ? "ArrowLeft" : "ArrowRight";
    const back = locale === "ar" ? "ArrowRight" : "ArrowLeft";
    let next = value;
    if (event.key === forward || event.key === "ArrowUp") next = Math.min(5, value + 1);
    else if (event.key === back || event.key === "ArrowDown") next = Math.max(1, value - 1);
    else return;
    event.preventDefault();
    onChange(next);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
    buttons[next - 1]?.focus();
  };

  return (
    <div className="pr-starinput">
      <div role="radiogroup" aria-labelledby={labelId} className="pr-starinput__row" onKeyDown={onKeyDown} onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} — ${t.ratingLabels[n]}`}
            tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1}
            className="pr-starinput__btn"
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(0)}
            onClick={() => onChange(n)}
          >
            <Star filled={n <= shown} size={46} />
          </button>
        ))}
      </div>
      <p className="pr-starinput__hint" aria-live="polite">
        {shown ? t.ratingLabels[shown] : t.ratingHint}
      </p>
    </div>
  );
}

const TAG_ICONS: Record<ReviewTag, string> = {
  easy_ordering: "M3 4h2.4l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h7.9a1.5 1.5 0 0 0 1.45-1.1L20 8H6.3M9.5 20a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8zm7 0a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8z",
  on_time_delivery: "M2.5 6.5h11v9.5h-11zM13.5 9.5h3.8l3.2 3.3V16h-7zM7 18.5a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4zm10 0a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z",
  print_quality: "M12 14.5a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM9.6 8.6l1.7 1.7 3.2-3.4M8.4 13.4L7 21.5l5-2.8 5 2.8-1.4-8.1",
  value_for_money: "M12 10.5c3.9 0 7-1.3 7-3s-3.1-3-7-3-7 1.3-7 3 3.1 3 7 3zM5 7.5v4.5c0 1.7 3.1 3 7 3s7-1.3 7-3V7.5M5 12v4.5c0 1.7 3.1 3 7 3s7-1.3 7-3V12",
  customer_service: "M4.5 14v-2.5a7.5 7.5 0 0 1 15 0V14M4.5 13.5h2.5v5H5.5a1 1 0 0 1-1-1zM19.5 13.5H17v5h1.5a1 1 0 0 0 1-1zM19.5 17.5v1a2.5 2.5 0 0 1-2.5 2.5h-3.5",
  will_reorder: "M4.5 11a7.5 7.5 0 0 1 13-4.5L19.5 8.5M19.5 4.5v4h-4M19.5 13a7.5 7.5 0 0 1-13 4.5L4.5 15.5M4.5 19.5v-4h4",
};

export function TagIcon({ tag }: { tag: ReviewTag }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TAG_ICONS[tag]} />
    </svg>
  );
}

export function VerifiedIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function Arrow({ flip = false }: { flip?: boolean }) {
  return (
    <svg className={flip ? "pr-arrow pr-arrow--flip" : "pr-arrow"} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase();
}

/** One published review. Used by the homepage section, the reviews page and product pages. */
export function ReviewCard({ review, locale, clamp = false }: { review: PublicReview; locale: Locale; clamp?: boolean }) {
  const t = reviewStrings[locale];
  const product = review.products[0];
  const productName = product ? (locale === "ar" ? product.nameAr : product.nameEn) : null;

  return (
    <article className="pr-card">
      <Stars value={review.rating} locale={locale} />
      {review.comment ? (
        <p className={clamp ? "pr-card__text pr-card__text--clamp" : "pr-card__text"} dir="auto">
          {review.comment}
        </p>
      ) : null}
      {review.tags.length > 0 ? (
        <ul className="pr-card__tags">
          {review.tags.slice(0, clamp ? 2 : 6).map((tag) => (
            <li key={tag}>{t.tags[tag]}</li>
          ))}
        </ul>
      ) : null}
      <footer className="pr-card__foot">
        <span className="pr-avatar" aria-hidden="true">
          {initials(review.displayName)}
        </span>
        <span className="pr-card__who">
          <span className="pr-card__name" dir="auto">
            {review.displayName}
          </span>
          <span className="pr-card__meta">
            <span className="pr-verified">
              <VerifiedIcon />
              {t.verified}
            </span>
            {productName && product ? (
              <a href={`#/product/${product.slug}`} dir="auto">
                {productName}
              </a>
            ) : null}
            <time dateTime={review.createdAt}>{formatReviewDate(review.createdAt, locale)}</time>
          </span>
        </span>
      </footer>
    </article>
  );
}

export function RatingBadge({ average, count, locale }: { average: number; count: number; locale: Locale }) {
  const t = reviewStrings[locale];
  return (
    <span className="pr-badge">
      <bdi className="pr-badge__num">{average.toFixed(1)}</bdi>
      <Stars value={average} size={16} locale={locale} />
      <span className="pr-badge__count">{t.reviewsCount(count)}</span>
    </span>
  );
}
