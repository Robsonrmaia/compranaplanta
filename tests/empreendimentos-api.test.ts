import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { COOKIE, createAdminSession } from '../lib/server/session.js';

// Cliente Supabase falso: lancamentos fixos, unidades paginadas, com opção de falhar.
let falharUnidades = false;
let totalUnidades = 0;
const chamadasRange: [number, number][] = [];
const fake = {
  from(tabela: string) {
    const q: any = {
      _range: [0, 0] as [number, number],
      select() { return q; }, order() { return q; }, limit() { return q; }, in() { return q; },
      range(a: number, b: number) { q._range = [a, b]; chamadasRange.push([a, b]); return q; },
      then(resolve: any) {
        if (tabela === 'lancamentos') return resolve({ data: [{ id: 'L1', slug: 'a', status: 'publicado', ficha: { nome: 'A' } }], error: null });
        if (falharUnidades) return resolve({ data: null, error: { message: 'falhou' } });
        const [a, b] = q._range;
        const fim = Math.min(b, totalUnidades - 1);
        const data = [];
        for (let i = a; i <= fim; i++) data.push({ id: String(i).padStart(6, '0'), lancamento_id: 'L1', disponivel: i % 2 === 0 });
        return resolve({ data, error: null });
      },
    };
    return q;
  },
};

const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes?.(fake);

beforeEach(() => { process.env.COMPRA_SESSION_SECRET = SEGREDO; falharUnidades = false; chamadasRange.length = 0; });

const req = () => fakeReq({ method: 'GET', headers: { cookie: `${COOKIE}=${encodeURIComponent(createAdminSession())}` } });

test('conta todas as unidades mesmo com mais de uma página', async () => {
  totalUnidades = 2500;
  const { default: handler } = await import('../api/empreendimentos.js');
  const res = fakeRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.empreendimentos[0].unidades, 2500);
  assert.equal(res.body.empreendimentos[0].unidadesDisponiveis, 1250);
  assert.equal(chamadasRange.length, 3);
});

test('falha nas unidades não vira zero', async () => {
  falharUnidades = true;
  const { default: handler } = await import('../api/empreendimentos.js');
  const res = fakeRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.empreendimentos[0].unidades, null);
});
