# Compra na Planta · Sonho & Mar Imóveis

App para a documentação de compra de imóvel na planta:

1. A equipe gera um link por venda (empreendimento, unidade, condição de pagamento).
2. O cliente anexa RG/CNH, CPF, comprovante de residência e certidão de estado civil; a IA preenche os dados e ele só completa o restante.
3. No painel, a equipe confere a ficha, exporta (JSON, CSV, pacote para agente preencher o site da construtora) e gera a ficha em HTML no modelo de cada construtora para impressão.

## Etapas

| PR | Conteúdo | Estado |
|----|----------|--------|
| 1 | Base do app, login administrativo, lista de empreendimentos da Central de Lançamentos | este PR |
| 2 | Tabelas `compra_*` e bucket privado de documentos (migração só com autorização) | próximo |
| 3 | Formulário do cliente por link, upload e extração dos documentos | |
| 4 | Painel das fichas, conferência e exportações | |
| 5 | Ficha HTML por construtora para impressão | |

## Stack

- React 19 + Vite + TypeScript + Tailwind 4 (identidade Sonho & Mar: Atlântico, Oceano, Maré, Areia, Creme, Névoa; Playfair Display + Inter).
- Funções da Vercel em `api/`, com código de servidor em `lib/server/`.
- Supabase do CRM (`jgjwnjlkgaswbnhysmdt`), acessado **somente pelo servidor** com a service role. O navegador nunca recebe chave do Supabase.

## Segurança (mesmo padrão da segunda fase do CRM)

- Painel só para admin: senha em `COMPRA_ADMIN_PASSWORD`, sessão em cookie HttpOnly/Secure/SameSite=Strict assinado com HMAC (`COMPRA_SESSION_SECRET`), validade de 12 h.
- Gravações exigem Origin exato do app e token CSRF vinculado à sessão (`X-CSRF-Token`).
- Login com limite atômico de tentativas por IP e global, usando as funções SQL `crm_limite_consumir`/`crm_limite_zerar` já existentes no projeto (chaves com prefixo `cnp:`). IP pseudonimizado com HMAC.
- Sem configuração completa, o acesso falha fechado (503).
- Documentos pessoais (a partir do PR 2): bucket privado, links assinados de curta duração, nada público.

## Variáveis de ambiente (Vercel)

Veja `.env.example`. Todas são só de servidor; não use prefixo `VITE_`.

## Deploy e previews

`vercel.json` tem o Ignored Build Step da economia: previews só são gerados quando a mensagem do commit contém `[vercel-preview]`. Produção sempre gera.

## Comandos

```bash
npm install
npm test        # testes de sessão, CSRF, login e normalização
npm run build   # testes + typecheck + build
```
