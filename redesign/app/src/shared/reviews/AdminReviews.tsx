import { useCallback, useEffect, useState } from "react";
import { Stars } from "./ReviewBits";
import { reviewStrings } from "./reviews.i18n";
import { reviewsApi, type AdminReview, type Locale, type ModerationAction, type ReviewStatus } from "./reviewsApi";

const STATUSES: ReviewStatus[] = ["pending", "approved", "rejected"];

/**
 * Admin route (behind the site's existing admin login): the moderation queue.
 * Pending -> Approve / Reject / Edit. Nothing reaches the public site before "Approve".
 */
export function AdminReviews({ locale, onPending }: { locale: Locale; onPending?: (count: number) => void }) {
  const t = reviewStrings[locale];
  const [status, setStatus] = useState<ReviewStatus>("pending");
  const [items, setItems] = useState<AdminReview[]>([]);
  const [counts, setCounts] = useState<Record<ReviewStatus, number>>({ pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    reviewsApi
      .adminList(status)
      .then((data) => {
        setItems(data.items);
        setCounts(data.counts);
        onPending?.(data.counts.pending);
        setError("");
      })
      .catch(() => setError(t.actionFailed))
      .finally(() => setLoading(false));
  }, [status, t.actionFailed, onPending]);

  useEffect(load, [load]);

  const act = async (id: string, action: ModerationAction) => {
    try {
      await reviewsApi.moderate(id, action);
      load();
    } catch {
      setError(t.actionFailed);
    }
  };

  return (
    <section className="pr-root pr-admin" dir={locale === "ar" ? "rtl" : "ltr"}>
      <h1 className="pr-h2">{t.adminTitle}</h1>

      <div className="pr-tabs" role="tablist">
        {STATUSES.map((value) => (
          <button key={value} type="button" role="tab" aria-selected={status === value} className="pr-tab" onClick={() => setStatus(value)}>
            {t[value]} <bdi className="pr-tab__count">{counts[value]}</bdi>
          </button>
        ))}
      </div>

      {error ? (
        <p className="pr-error" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && items.length === 0 ? <p className="pr-empty">{t.adminEmpty}</p> : null}

      <div className="pr-admin__list" aria-busy={loading}>
        {items.map((review) => (
          <AdminRow key={review.id} review={review} locale={locale} onAction={(action) => act(review.id, action)} />
        ))}
      </div>
    </section>
  );
}

function AdminRow({ review, locale, onAction }: { review: AdminReview; locale: Locale; onAction: (action: ModerationAction) => void }) {
  const t = reviewStrings[locale];
  const [mode, setMode] = useState<"view" | "edit" | "reject">("view");
  const [text, setText] = useState(review.commentPublic ?? "");
  const [name, setName] = useState(review.displayName);
  const [reason, setReason] = useState("");
  const edited = (review.commentPublic ?? "") !== (review.commentOriginal ?? "");

  return (
    <article className="pr-row">
      <header className="pr-row__head">
        <Stars value={review.rating} locale={locale} />
        <span className="pr-row__meta">
          <bdi>#{review.orderNumber}</bdi> · <span dir="auto">{review.customerName}</span> ·{" "}
          <time dateTime={review.createdAt}>
            {new Intl.DateTimeFormat(locale === "ar" ? "ar-KW-u-nu-latn" : "en-GB", { dateStyle: "medium", timeZone: "Asia/Kuwait" }).format(new Date(review.createdAt))}
          </time>
        </span>
        {review.featured ? <span className="pr-flag">{t.feature}</span> : null}
      </header>

      {!review.consentPublish ? <p className="pr-notice">{t.noConsent}</p> : null}
      {review.isTest ? <p className="pr-notice">{t.testOrder}</p> : null}

      {mode === "edit" ? (
        <div className="pr-row__edit">
          <label className="pr-label">
            {t.nameLabel}
            <input className="pr-input" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} dir="auto" />
          </label>
          <label className="pr-label">
            {t.publicText}
            <textarea className="pr-input pr-input--area" rows={4} maxLength={1000} value={text} onChange={(event) => setText(event.target.value)} dir="auto" />
          </label>
          <p className="pr-muted pr-small">{t.editNote}</p>
          {review.commentOriginal ? (
            <p className="pr-original" dir="auto">
              <strong>{t.original}:</strong> {review.commentOriginal}
            </p>
          ) : null}
        </div>
      ) : (
        <>
          <p className="pr-row__name" dir="auto">
            {review.displayName}
          </p>
          {review.commentPublic ? (
            <p className="pr-row__text" dir="auto">
              {review.commentPublic}
            </p>
          ) : null}
          {edited && review.commentOriginal ? (
            <p className="pr-original" dir="auto">
              <strong>{t.original}:</strong> {review.commentOriginal}
            </p>
          ) : null}
          {review.tags.length > 0 ? (
            <ul className="pr-card__tags">
              {review.tags.map((tag) => (
                <li key={tag}>{t.tags[tag]}</li>
              ))}
            </ul>
          ) : null}
          {review.products.length > 0 ? (
            <p className="pr-muted pr-small" dir="auto">
              {review.products.map((p) => (locale === "ar" ? p.nameAr : p.nameEn)).join(locale === "ar" ? "، " : ", ")}
            </p>
          ) : null}
          {review.status === "rejected" && review.rejectReason ? <p className="pr-muted pr-small">{review.rejectReason}</p> : null}
        </>
      )}

      {mode === "reject" ? (
        <label className="pr-label">
          {t.rejectReason}
          <input className="pr-input" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} dir="auto" />
        </label>
      ) : null}

      <footer className="pr-row__actions">
        {mode === "edit" ? (
          <>
            <button
              type="button"
              className="pr-btn pr-btn--primary"
              disabled={!name.trim()}
              onClick={() => {
                onAction({ action: "edit", commentPublic: text.trim(), displayName: name.trim() });
                setMode("view");
              }}
            >
              {t.save}
            </button>
            <button type="button" className="pr-btn" onClick={() => setMode("view")}>
              {t.cancel}
            </button>
          </>
        ) : mode === "reject" ? (
          <>
            <button type="button" className="pr-btn pr-btn--danger" onClick={() => onAction({ action: "reject", rejectReason: reason.trim() })}>
              {t.reject}
            </button>
            <button type="button" className="pr-btn" onClick={() => setMode("view")}>
              {t.cancel}
            </button>
          </>
        ) : (
          <>
            {review.status !== "approved" ? (
              <button type="button" className="pr-btn pr-btn--primary" disabled={!review.consentPublish || review.isTest} onClick={() => onAction({ action: "approve" })}>
                {t.approve}
              </button>
            ) : (
              <button type="button" className="pr-btn" onClick={() => onAction({ action: "feature", featured: !review.featured })}>
                {review.featured ? t.unfeature : t.feature}
              </button>
            )}
            <button type="button" className="pr-btn" onClick={() => setMode("edit")}>
              {t.edit}
            </button>
            {review.status !== "rejected" ? (
              <button type="button" className="pr-btn pr-btn--quiet-danger" onClick={() => setMode("reject")}>
                {review.status === "approved" ? t.unpublish : t.reject}
              </button>
            ) : null}
          </>
        )}
      </footer>
    </article>
  );
}
