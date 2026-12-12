export const SEGREDO = 'segredo-de-teste-com-mais-de-32-caracteres-123';

export function fakeRes() {
  const res: any = { statusCode: 200, headers: {} as Record<string, string>, body: undefined as any };
  res.setHeader = (k: string, v: string) => { res.headers[k.toLowerCase()] = v; };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.json = (b: any) => { res.body = b; return res; };
  return res;
}

export function fakeReq(opts: { method?: string; body?: any; headers?: Record<string, string> } = {}) {
  return {
    method: opts.method || 'POST',
    body: opts.body || {},
    headers: { host: 'compranaplanta.vercel.app', 'x-forwarded-proto': 'https', ...((opts.method || 'POST') === 'GET' ? {} : { 'content-type': 'application/json' }), ...(opts.headers || {}) },
  };
}

export const cookieDe = (res: any) => String(res.headers['set-cookie'] || '').split(';')[0];
