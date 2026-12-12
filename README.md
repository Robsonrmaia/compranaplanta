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
- Venda e primeiro convite nascem juntos numa só transação (`compra_criar_venda_com_convite`), com chave de idempotência gerada pelo painel: repetir o mesmo envio não duplica a venda; gera outro link e revoga o anterior.
- Um convite aberto por venda. Criar, renovar (`compra_criar_convite`), cancelar (`compra_cancelar_convites`) e abrir (`compra_abrir_convite`) travam a venda na mesma ordem. Venda concluída ou cancelada não recebe link novo e seus links deixam de abrir.
- A abertura pelo cliente (`POST /api/convite`) confere método, Origin, tamanho, JSON e formato do token antes de qualquer consulta; só então consome o limite por IP (30 em 15 min). Responde igual para link inexistente, expirado, cancelado ou de venda encerrada.
- Todas as rotas aceitam só `application/json`, medem o corpo efetivo, recusam campos inesperados e registram erros sem dados pessoais.
- LGPD: `lib/server/eliminacao.ts` apaga os arquivos de uma venda encerrada e só então anonimiza a venda e remove os registros (o banco confere o Storage antes). Nada roda sozinho; prazos de retenção ficam em `compra_retencao`, vazios até aprovação.
- Reversão da migração em `supabase/reversao/` (fora da pasta de migrações): caminho A antes de dados reais, caminho B depois do uso. Ambos recusam rodar com arquivos no bucket.
- Tabelas `compra_vendas`, `compra_convites`, `compra_documentos`, `compra_retencao`, `compra_eliminacoes` e bucket privado `compra-documentos`: migração em `supabase/migrations/20261212190000_compra_vendas_convites.sql`, **aplicada somente com autorização**. RLS ligado, nenhuma política, tudo revogado de `anon`/`authenticated`; só a `service_role` lê e grava. Enquanto a migração não for aplicada, o painel mostra as unidades e avisa que as vendas estão pendentes.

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
