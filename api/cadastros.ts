import { rota } from '../lib/server/http.js';
import { requireAdmin } from '../lib/server/session.js';
import { obterLimiteStore, chaveIp } from '../lib/server/limite.js';
import { buscarCadastros, filtroBusca, referenciaCadastro, resumoExtras } from '../lib/server/cadastros.js';

export default rota(async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const filtro = filtroBusca(req.body.termo);
  if (!filtro) return res.status(400).json({ success: false, error: 'Digite ao menos três letras do nome, o telefone completo com DDD ou o CPF.' });
  const limite = await obterLimiteStore().consumir(chaveIp('cadastros', req), 30, 300, 300, 900);
  if (!limite.permitido) return res.status(429).json({ success: false, error: 'Aguarde alguns minutos antes de buscar novamente.' });
  // Resultados parciais. A seleção confirma a mesma ficha, mesmo que a ordem da busca mude.
  const resultados = (await buscarCadastros(filtro)).map(r => ({ r, referencia: referenciaCadastro(r) }));
  if (req.body.referencia !== undefined) {
    const item = resultados.find(i => i.referencia === req.body.referencia);
    if (!item) return res.status(409).json({ success: false, error: 'O cadastro mudou. Busque novamente.' });
    // CPF, RG, endereço e cônjuge não vão para o navegador do painel: a venda busca de novo no servidor.
    const { extras, ...contato } = item.r;
    return res.status(200).json({ success: true, cadastro: { ...contato, referencia: item.referencia, traz: extras ? resumoExtras(extras) : [] } });
  }
  return res.status(200).json({ success: true, resultados: resultados.map(({ r, referencia }) => ({
    referencia, nome: r.nome, origem: r.origem, data: r.data,
    whatsapp: r.whatsapp && 'Final ' + r.whatsapp.slice(-4),
    email: r.email && r.email.slice(0, 1) + '…@' + r.email.split('@')[1],
  })) });
}, { metodos: ['POST'], exigirOrigin: true, campos: ['termo', 'referencia'], limiteBytes: 512 });
