# Inspetor privado de documentos

Proposta para homologação em infraestrutura da Sonho & Mar. A publicação do site na Vercel não instala o contêiner. A rota de envio ao comprador segue desativada. A leitura local continua independente.

O servidor envia apenas os bytes e o tipo do documento ao inspetor por HTTPS. O nome original, o CPF digitado, o convite e os identificadores da venda ficam fora da requisição. O documento em si pode conter dados pessoais. A assinatura HMAC vincula o laudo ao conteúdo, tipo, tamanho, instante e número aleatório da requisição. O prazo para admitir uma requisição é de 60 segundos. Limitar repetições no proxy privado.

A análise exige ClamAV com assinaturas recentes e uma segunda verificação por Pillow ou pikepdf. Só um laudo limpo, válido e assinado autoriza o próximo passo. A decisão não comprova autenticidade nem elimina todo risco. Critérios provisórios de homologação incluem imagens JPEG, PNG e WebP de quadro único até 25 milhões de pixels e PDF estático de até seis páginas. PDFs com senha, anotações, formulários ou conteúdo ativo podem ser recusados, inclusive originais legítimos. HEIC fica disponível só na leitura local compatível. Não converter documentos assinados sem manter o original e validar a necessidade com a equipe.

## Operação isolada antes de habilitar

- Construir com contexto na pasta inspecao. Manter o serviço em rede privada com proxy HTTPS autenticado, limite de 8 MiB por corpo, restrição de origem de rede, sem registro de corpo ou cabeçalhos, sem cache, compressão ou redirecionamento. Preservar Content-Length, Content-Type e X-Laudo.
- Executar sem privilégios, sem saída para internet, sem acesso ao CRM, sem capacidades Linux, com raiz somente leitura, limites de CPU, memória e processos. Montar /tmp em memória com permissão de escrita para UID 10001 e limite de espaço. Reciclar o contêiner após interrupção abrupta para descartar resíduos.
- Atualizar as bases oficiais por processo separado e montar /var/lib/clamav somente para leitura. Verificar proprietário, permissões e atualização. A execução recusa laudo limpo quando o scanner relata erro, alerta ou base vencida. Medir tempo e memória por arquivo e por lote antes de dimensionar o transporte.
- Definir COMPRA_INSPECAO_SECRET separadamente por ambiente no inspetor e no servidor do app. Usar segredo aleatório exclusivo de pelo menos 32 bytes. No servidor do app, COMPRA_INSPECAO_ORIGIN deve conter apenas a origem HTTPS aprovada, sem barra final. Nenhum segredo no navegador.
- Em ambiente isolado, executar testes com amostras fictícias, antivírus real atualizado, base desatualizada, indisponibilidade e interrupção do processo. Validar limpeza, limites e ausência de dados nos logs. Somente após isso avaliar liberação junto com as demais pendências de recebimento.

## Testes locais

Em ambiente Python 3.12 com as dependências de requirements.txt, executar `python -B inspecao/test_servico.py` a partir da raiz. As bibliotecas de imagem e PDF processam arquivos sintéticos reais. Os testes simulam o executável ClamAV e não certificam a detecção de vírus. A suíte TypeScript testa a validação dos laudos e o bloqueio do armazenamento.
