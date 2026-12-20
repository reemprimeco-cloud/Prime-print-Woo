import { bagOverlayDataUrl, isParametricTemplate, stickerOverlayDataUrl, withBinding, type BagParams, type BagPanel, type Binding, type DesignJSON, type Issue, type Spec, type StickerParams, type TemplateKey } from '@binder/shared';
import type { EditorConfig } from './config';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public errors: Issue[] = [],
  ) {
    super(message);
  }
}

export interface TemplateInfo {
  template: TemplateKey;
  spec: Spec;
  /** Signed URL of the guide PNG; empty for the sticker template, whose guide is drawn from the spec. */
  overlay_url: string;
}

/** The guide image an editor lays over the canvas. A bag's guide names its panels; pass the labels in the customer's language. */
export function overlayUrlFor(tpl: TemplateInfo, bagLabels: Partial<Record<BagPanel, string>> = {}): string {
  if (tpl.spec.template === 'uvdtf') return ''; // No bleed, no cut line: nothing to draw over the artboard.
  if (tpl.spec.bag) return bagOverlayDataUrl(tpl.spec, bagLabels);
  return tpl.overlay_url || (tpl.spec.sticker ? stickerOverlayDataUrl(tpl.spec) : '');
}

export interface UploadResult {
  url: string;
  /** Downsized copy for on-screen use; absent when the original is small or could not be resized. */
  proxy_url?: string | null;
  source_px: { w: number; h: number };
  bytes: number;
  mime: string;
}

export type DesignStatus = 'draft' | 'rendering' | 'ready' | 'failed';

export interface DesignRecord {
  id: number;
  status: DesignStatus;
  preview_url: string | null;
  proof_url: string;
  errors: Issue[] | null;
  design_json?: DesignJSON;
}

/** Thin client for the binder/v1 REST API. Guests are identified by the session-token header. */
export function createApi(cfg: EditorConfig) {
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    Accept: 'application/json',
    'X-Binder-Session': cfg.sessionToken,
    ...extra,
  });

  async function parse<T>(res: Response): Promise<T> {
    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      throw new ApiError(res.status, String(body.code ?? 'error'), String(body.message ?? res.statusText), (body.data?.errors ?? []) as Issue[]);
    }
    return body as T;
  }

  const json = <T>(path: string, method: string, body?: unknown): Promise<T> =>
    fetch(`${cfg.rest}${path}`, {
      method,
      credentials: 'same-origin',
      headers: headers(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).then((r) => parse<T>(r));

  return {
    /**
     * The template's spec and guide. A sticker sends its size and shape, a
     * bag its width, height and depth; a binder cover sends which way it
     * opens and gets the spec with the cover panels named for that side (and
     * the matching guide drawing).
     */
    template(t: TemplateKey, opts: { sticker?: StickerParams; bag?: BagParams; binding?: Binding } = {}) {
      const parametric = isParametricTemplate(t);
      const q =
        t === 'bag' && opts.bag
          ? `?w=${opts.bag.w_mm}&h=${opts.bag.h_mm}&d=${opts.bag.d_mm}`
          : parametric && opts.sticker
          ? `?w=${opts.sticker.w_mm}&h=${opts.sticker.h_mm}&shape=${encodeURIComponent(opts.sticker.shape)}`
          : !parametric
            ? `?binding=${opts.binding ?? 'ltr'}`
            : '';
      return json<TemplateInfo>(`/template/${t}${q}`, 'GET').then((info) =>
        parametric ? info : { ...info, spec: withBinding(info.spec, opts.binding ?? 'ltr') },
      );
    },

    /**
     * New store: the image goes straight to storage (the store's server takes requests of a few MB only), then the server
     * checks it and answers with the same result as before. XHR for the upload so the customer sees a progress bar.
     */
    async upload(file: File, onProgress: (fraction: number) => void): Promise<UploadResult> {
      const plan = await json<{ key: string; sig: string; upload: { method: string; url: string; headers: Record<string, string> } }>('/upload/prepare', 'POST', { fileName: file.name, size: file.size, contentType: file.type || undefined });
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(plan.upload.method || 'PUT', plan.upload.url);
        for (const [k, v] of Object.entries(plan.upload.headers ?? {})) xhr.setRequestHeader(k, v);
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(0.97, e.loaded / e.total));
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'binder_upload_failed', 'Upload failed')));
        xhr.onerror = () => reject(new ApiError(0, 'network', 'Network error'));
        xhr.send(file);
      });
      const done = await json<UploadResult>('/upload/commit', 'POST', { key: plan.key, sig: plan.sig });
      onProgress(1);
      return done;
    },

    saveDesign(design: DesignJSON, warnings: Issue[], id?: number) {
      return json<DesignRecord>('/design', 'POST', {
        ...(id ? { id } : {}),
        session_token: cfg.sessionToken,
        product_id: cfg.productId,
        template: design.template,
        mode: design.mode,
        design_json: design,
        validation_warnings: warnings,
      });
    },

    getDesign: (id: number) => json<DesignRecord>(`/design/${id}`, 'GET'),
    preview: (id: number) => json<{ preview_url: string }>(`/design/${id}/preview`, 'POST', {}),   // the store's server takes JSON only
    finalize: (id: number) => json<DesignRecord>(`/design/${id}/finalize`, 'POST', {}),
    status: (id: number) => json<DesignRecord>(`/design/${id}/status`, 'GET'),
  };
}

export type Api = ReturnType<typeof createApi>;
