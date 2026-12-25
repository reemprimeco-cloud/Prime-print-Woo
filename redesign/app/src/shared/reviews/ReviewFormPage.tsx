import { useEffect, useId, useState, type FormEvent } from "react";
import { StarInput, TagIcon } from "./ReviewBits";
import { reviewStrings } from "./reviews.i18n";
import { REVIEW_TAGS, ReviewsApiError, reviewsApi, type Locale, type ReviewFormData, type ReviewTag } from "./reviewsApi";

const WHATSAPP_URL = "https://wa.me/96565068000";
const MAX_COMMENT = 1000;

type Stage =
  | { kind: "loading" }
  | { kind: "ready"; form: ReviewFormData }
  | { kind: "blocked"; message: string }
  | { kind: "done"; rating: number };

/**
 * Route: #/review/:token   (the email links here, optionally with ?rating=1..5)
 * `locale` is the site's current language; the order's language is used if the prop is omitted.
 */
export function ReviewFormPage({ token, initialRating = 0, locale: siteLocale }: { token: string; initialRating?: number; locale?: Locale }) {
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [rating, setRating] = useState(initialRating >= 1 && initialRating <= 5 ? Math.round(initialRating) : 0);
  const [tags, setTags] = useState<ReviewTag[]>([]);
  const [comment, setComment] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [consent, setConsent] = useState(true);
  const [website, setWebsite] = useState(""); // honeypot, hidden from people
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const ratingLabelId = useId();
  const fieldId = useId();

  const locale: Locale = siteLocale ?? (stage.kind === "ready" ? stage.form.locale : "ar");
  const t = reviewStrings[locale];

  useEffect(() => {
    let cancelled = false;
    reviewsApi
      .form(token)
      .then((form) => {
        if (cancelled) return;
        setDisplayName(form.suggestedName);
        setStage({ kind: "ready", form });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        const strings = reviewStrings[siteLocale ?? "ar"];
        const status = cause instanceof ReviewsApiError ? cause.status : 0;
        setStage({
          kind: "blocked",
          message: status === 409 ? strings.errAlready : status === 410 ? strings.errExpired : status === 404 ? strings.errNotFound : strings.errGeneric,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, siteLocale]);

  const toggleTag = (tag: ReviewTag) => setTags((current) => (current.includes(tag) ? current.filter((x) => x !== tag) : [...current, tag]));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    if (rating === 0) return setError(t.ratingRequired);
    if (!displayName.trim()) return setError(t.nameRequired);
    setError("");
    setSending(true);
    try {
      await reviewsApi.submit({ token, rating, tags, comment: comment.trim(), displayName: displayName.trim(), consent, website });
      setStage({ kind: "done", rating });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (cause) {
      setError(cause instanceof ReviewsApiError && cause.status === 409 ? t.errAlready : t.errGeneric);
    } finally {
      setSending(false);
    }
  };

  if (stage.kind === "loading") {
    return (
      <section className="pr-root pr-form" dir={locale === "ar" ? "rtl" : "ltr"} aria-busy="true">
        <div className="pr-panel pr-panel--center">
          <p className="pr-muted">{t.loading}</p>
        </div>
      </section>
    );
  }

  if (stage.kind === "blocked" || stage.kind === "done") {
    const low = stage.kind === "done" && stage.rating <= 3;
    return (
      <section className="pr-root pr-form" dir={locale === "ar" ? "rtl" : "ltr"}>
        <div className="pr-panel pr-panel--center" role="status">
          {stage.kind === "done" ? (
            <>
              <span className="pr-check" aria-hidden="true">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <h1 className="pr-h1">{low ? t.sorryTitle : t.thanksTitle}</h1>
              <p className="pr-lead">{low ? t.sorryBody : t.thanksBody}</p>
            </>
          ) : (
            <p className="pr-lead">{stage.message}</p>
          )}
          <div className="pr-actions">
            {low || stage.kind === "blocked" ? (
              <a className="pr-btn pr-btn--primary" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                {t.whatsapp}
              </a>
            ) : null}
            <a className={low || stage.kind === "blocked" ? "pr-btn" : "pr-btn pr-btn--primary"} href="#/shop">
              {t.backToShop}
            </a>
          </div>
        </div>
      </section>
    );
  }

  const { form } = stage;
  return (
    <section className="pr-root pr-form" dir={locale === "ar" ? "rtl" : "ltr"}>
      <header className="pr-form__head">
        <h1 className="pr-h1">{t.formTitle}</h1>
        <p className="pr-lead">{t.formIntro(form.firstName)}</p>
        <p className="pr-pill">
          {t.order} <bdi>#{form.orderNumber}</bdi>
          {form.products.length > 0 ? <span dir="auto"> · {form.products.map((p) => (locale === "ar" ? p.nameAr : p.nameEn)).join(locale === "ar" ? "، " : ", ")}</span> : null}
        </p>
      </header>

      <form className="pr-panel" onSubmit={onSubmit} noValidate>
        <h2 className="pr-q" id={ratingLabelId}>
          {t.ratingQuestion}
        </h2>
        <StarInput value={rating} onChange={(value) => { setRating(value); setError(""); }} locale={locale} labelId={ratingLabelId} />

        <hr className="pr-rule" />

        <h2 className="pr-q">
          {t.tagsQuestion} <span className="pr-q__sub">{t.tagsHint}</span>
        </h2>
        <div className="pr-tags">
          {REVIEW_TAGS.map((tag) => (
            <button key={tag} type="button" className="pr-tag" aria-pressed={tags.includes(tag)} onClick={() => toggleTag(tag)}>
              <TagIcon tag={tag} />
              <span>{t.tags[tag]}</span>
            </button>
          ))}
        </div>

        <label className="pr-q pr-q--field" htmlFor={`${fieldId}-comment`}>
          {t.commentQuestion} <span className="pr-q__sub">{t.optional}</span>
        </label>
        <textarea
          id={`${fieldId}-comment`}
          className="pr-input pr-input--area"
          rows={4}
          maxLength={MAX_COMMENT}
          placeholder={t.commentPlaceholder}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          dir="auto"
        />

        <label className="pr-q pr-q--field" htmlFor={`${fieldId}-name`}>
          {t.nameLabel}
        </label>
        <input
          id={`${fieldId}-name`}
          className="pr-input"
          type="text"
          maxLength={40}
          autoComplete="given-name"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          dir="auto"
        />

        <label className="pr-consent">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>
            {t.consent}
            <small>{t.consentNote}</small>
          </span>
        </label>

        {/* Honeypot: off-screen and skipped by keyboard and screen readers. */}
        <div className="pr-hp" aria-hidden="true">
          <label>
            Website
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
          </label>
        </div>

        {error ? (
          <p className="pr-error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="pr-btn pr-btn--primary pr-btn--wide" disabled={sending}>
          {sending ? t.sending : t.submit}
        </button>
      </form>
    </section>
  );
}

/** Reads "#/review/<token>?rating=5" from the hash router. Returns null on other routes. */
export function parseReviewRoute(hash: string = window.location.hash): { token: string; rating: number } | null {
  const match = /^#\/review\/([A-Za-z0-9_-]{20,100})(?:\?(.*))?$/.exec(hash);
  if (!match) return null;
  const rating = Number(new URLSearchParams(match[2] ?? "").get("rating"));
  return { token: match[1], rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0 };
}
