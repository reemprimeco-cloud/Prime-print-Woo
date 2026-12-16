/**
 * Connection to the store's server. Off in the preview (sample data, nothing is saved); on in the connected test site
 * (build with VITE_CONNECTED=1). The site and the API are served from one origin, so there is no URL to configure.
 */
export const connected = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CONNECTED === '1';

export class ApiError extends Error {
  code: string;
  field?: string;
  status: number;
  constructor(status: number, code: string, message: string, field?: string) { super(message); this.status = status; this.code = code; this.field = field; }
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const r = await fetch(path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.error ?? 'ERROR', data?.message ?? 'Something went wrong', data?.field);
  return data as T;
}
export const api = {
  get: <T = any>(path: string) => call<T>('GET', path),                                                          // eslint-disable-line @typescript-eslint/no-explicit-any
  del: <T = any>(path: string) => call<T>('DELETE', path, {}),   // the server accepts only JSON bodies on writes, so a delete sends an empty one
                                                    // eslint-disable-line @typescript-eslint/no-explicit-any
  post: <T = any>(path: string, body: unknown = {}, headers?: Record<string, string>) => call<T>('POST', path, body, headers),   // eslint-disable-line @typescript-eslint/no-explicit-any
};
