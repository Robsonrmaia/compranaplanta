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

## Vendas e convites do cliente

- No painel, tocar num empreendimento abre as unidades, a **Nova venda** e as vendas já abertas.
- Nova venda: unidade (ou a definir), nome e WhatsApp do cliente e validade do link (3, 7, 15 ou 30 dias).
- O convite é um link sem senha (`/convite#<token>`). O token tem 32 bytes aleatórios, aparece uma única vez e fica depois do `#`, então não vai para logs de acesso nem para o Referer. O banco guarda só o SHA-256 dele.
- Um convite aberto por venda: gerar um novo cancela o anterior (função `compra_criar_convite`, com trava da venda). O link pode ser cancelado a qualquer momento.
- A abertura pelo cliente (`POST /api/convite`) tem limite por IP e responde igual para link inexistente, expirado ou cancelado.
- Tabelas `compra_vendas`, `compra_convites`, `compra_documentos` e bucket privado `compra-documentos`: migração em `supabase/migrations/20261212190000_compra_vendas_convites.sql`, **aplicada somente com autorização**. RLS ligado, nenhuma política, tudo revogado de `anon`/`authenticated`; só a `service_role` lê e grava. Enquanto a migração não for aplicada, o painel mostra as unidades e avisa que as vendas estão pendentes.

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
