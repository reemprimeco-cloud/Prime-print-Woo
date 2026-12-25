export type Locale = "ar" | "en";

export const REVIEW_TAGS = [
  "easy_ordering",
  "on_time_delivery",
  "print_quality",
  "value_for_money",
  "customer_service",
  "will_reorder",
] as const;
export type ReviewTag = (typeof REVIEW_TAGS)[number];

export interface ReviewProduct {
  slug: string;
  nameAr: string;
  nameEn: string;
}

export interface PublicReview {
  id: string;
  rating: number;
  tags: ReviewTag[];
  comment: string | null;
  displayName: string;
  products: ReviewProduct[];
  featured: boolean;
  createdAt: string;
}

export interface ReviewSummary {
  count: number;
  average: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface ReviewFormData {
  orderNumber: string;
  firstName: string;
  suggestedName: string;
  locale: Locale;
  products: ReviewProduct[];
}

export type ReviewStatus = "pending" | "approved" | "rejected";

export interface AdminReview {
  id: string;
  rating: number;
  tags: ReviewTag[];
  commentOriginal: string | null;
  commentPublic: string | null;
  displayName: string;
  products: ReviewProduct[];
  consentPublish: boolean;
  status: ReviewStatus;
  featured: boolean;
  rejectReason: string | null;
  createdAt: string;
  orderNumber: string;
  customerName: string;
  /** Placed with the test code: it can be read here but never published. */
  isTest: boolean;
}

export type ModerationAction =
  | { action: "approve" }
  | { action: "reject"; rejectReason?: string }
  | { action: "edit"; commentPublic: string; displayName: string }
  | { action: "feature"; featured: boolean };

export class ReviewsApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

const baseUrl = "/api"; // the site and its API share one origin; staff are known by their session cookie

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, init);
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ReviewsApiError(response.status, body?.error ?? "request_failed");
  }
  return response.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const reviewsApi = {
  form: (token: string) => request<ReviewFormData>("/reviews/form", { headers: { "x-review-token": token } }),

  submit: (payload: {
    token: string;
    rating: number;
    tags: ReviewTag[];
    comment: string;
    displayName: string;
    consent: boolean;
    website: string;
  }) => request<{ ok: true }>("/reviews/submit", json("POST", payload)),

  list: (params: { product?: string; featured?: boolean; rating?: number; limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.product) query.set("product", params.product);
    if (params.featured) query.set("featured", "1");
    if (params.rating) query.set("rating", String(params.rating));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.offset) query.set("offset", String(params.offset));
    return request<{ items: PublicReview[]; summary: ReviewSummary }>(`/reviews/public?${query}`);
  },

  adminList: (status: ReviewStatus) =>
    request<{ items: AdminReview[]; counts: Record<ReviewStatus, number> }>(`/admin/reviews?status=${status}`, {
      credentials: "include",
    }),

  moderate: (id: string, action: ModerationAction) =>
    request<{ ok: true }>(`/admin/reviews/${id}`, { ...json("PATCH", action), credentials: "include" }),
};
