import { useLang } from '../../shared/i18n';
import { parseReviewRoute, ReviewFormPage as Form } from '../../shared/reviews/ReviewFormPage';
import { ReviewsPage as List } from '../../shared/reviews/ReviewsPublic';

/** The page the review email opens: #/review/<token>?rating=4 */
export function ReviewFormPage({ token }: { token: string }) {
  const { lang } = useLang(), r = parseReviewRoute();
  return <Form token={r?.token ?? token} initialRating={r?.rating} locale={lang} key={`${token}-${r?.rating ?? 0}`} />;
}
export function ReviewsPage() { const { lang } = useLang(); return <List locale={lang} />; }
