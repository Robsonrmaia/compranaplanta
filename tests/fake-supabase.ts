/** Cliente Supabase falso e encadeável: registra as chamadas e responde por tabela/rpc. */
export type Chamada = { tabela?: string; rpc?: string; op: string; args: any[] };
export type Resolver = (c: { tabela: string; ops: Chamada[]; terminal: string }) => { data: any; error: any };

export function criarFake(resolver: Resolver, rpcResolver: (nome: string, args: any) => { data: any; error: any }) {
  const chamadas: Chamada[] = [];
  const fake = {
    chamadas,
    rpc(nome: string, args: any) {
      chamadas.push({ rpc: nome, op: 'rpc', args: [args] });
      return Promise.resolve(rpcResolver(nome, args));
    },
    from(tabela: string) {
      const ops: Chamada[] = [];
      const fim = (terminal: string) => Promise.resolve(resolver({ tabela, ops, terminal }));
      const q: any = new Proxy({}, {
        get(_, prop: string) {
          if (prop === 'then') return (ok: any, falha: any) => fim('lista').then(ok, falha);
          if (prop === 'single' || prop === 'maybeSingle') return () => fim(prop);
          return (...args: any[]) => { const c = { tabela, op: prop, args }; ops.push(c); chamadas.push(c); return q; };
        },
      });
      return q;
    },
  };
  return fake;
}
