import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { chaveIp, obterLimiteStore, REGRAS_CONVITE } from '../lib/server/limite.js';
import { codigoValido, hashConvite, hashToken, tokenComFormatoValido } from '../lib/server/convites.js';
import { pendenciasAreias } from '../lib/server/areias-obrigatorios.js';
import { conferenciaAreias } from '../lib/server/areias-conferencia.js';
import { avisarFichaRecebida } from '../lib/server/aviso-ficha.js';
import { semValores } from '../lib/server/areias-valores.js';

const pessoas = 'nome escolaridade estado nacionalidade naturalidade nascimento regime rg orgaoEmissor cpf profissao renda empresa admissao banco ag conta logradouro numero complemento bairro cep cidade telefone whatsapp email'.split(' ');
const campos = ['token','codigo','confirmacao','unidade','torre','gerente','corretor','hora','meio','destino','extrahora','extrameio','extradestino','obs','dia','local','data',
  ...['titular.', 'conjuge.'].flatMap(p=>pessoas.map(c=>p+c)),
  ...Array.from({length:12},(_,i)=>[1,2,4].map(j=>'r'+i+'c'+j)).flat()];
const INDISPONIVEL = { success:false, code:'convite_indisponivel', error:'Confira seu convite, código e unidade. Se já enviou, consulte a equipe.' };
function bloqueado(res: any, retryAfter: number) {
  res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
  return res.status(429).json({ success: false, error: `Muitas tentativas. Seus dados continuam na tela: tente de novo em ${Math.max(1, Math.ceil(retryAfter / 60))} minutos.` });
}
async function handler(req: any, res: any) {
  const { token, codigo } = req.body;
  if (!tokenComFormatoValido(token) || !codigoValido(codigo)) return res.status(404).json(INDISPONIVEL);

  try {
    const store = obterLimiteStore();
    const r = REGRAS_CONVITE.porIp;
    const consumo = await store.consumir(chaveIp('convite', req), r.limite, r.janelaSeg, r.bloqueioSeg, r.bloqueioMaxSeg);
    if (!consumo.permitido) return bloqueado(res, consumo.retryAfter);
  } catch (e) {
    const diagnostico = logErro('convite limitador', e);
    return res.status(503).json({ success: false, error: 'Convite indisponível no momento. Tente novamente em instantes.', diagnostico });
  }

  const hash = hashConvite(token, codigo);

  // A parte 04 (valores, vencimentos e observações) é da equipe: o que vier do cliente é descartado.
  const {token: _token, codigo: _codigo, ...recebida} = req.body;
  const ficha = semValores(recebida) as Record<string, string>;
  if (Object.values(ficha).some(v=>typeof v !== 'string') || ficha.confirmacao !== 'sim' ||
      !ficha['titular.nome']?.trim() || !/^\d{11}$/.test((ficha['titular.cpf']||'').replace(/[.\s-]/g,'')) ||
      !ficha['titular.whatsapp']?.trim()) {
    return res.status(400).json({success:false,error:'Confira nome, CPF, celular com DDD e confirmação.'});
  }
  const faltam = pendenciasAreias(ficha, { semValores: true });
  if (faltam.length) {
    return res.status(400).json({success:false,code:'dados_incompletos',faltam,
      error:'Antes de enviar, preencha: '+faltam.slice(0,6).join(', ')+(faltam.length>6?' e mais '+(faltam.length-6)+'.':'.')});
  }
  const pontos = conferenciaAreias(ficha);
  if (pontos.length) {
    return res.status(400).json({success:false,code:'dados_incoerentes',pontos,
      error:'Antes de enviar, corrija: '+pontos.slice(0,4).map(x=>x.texto).join('; ')+(pontos.length>4?' e mais '+(pontos.length-4)+'.':'.')});
  }
  // Só conta no teto do convite o envio completo: corrigir um campo e tentar de novo não bloqueia o cliente.
  // O teto permanece mesmo se o endereço de origem mudar.
  try {
    const limite = await obterLimiteStore().consumir('cnp:codigo:' + hashToken(token), 5, 900, 900, 14400);
    if (!limite.permitido) return bloqueado(res, limite.retryAfter);
  } catch (e) {
    const diagnostico = logErro('convite limitador', e);
    return res.status(503).json({ success: false, error: 'Convite indisponível no momento. Tente novamente em instantes.', diagnostico });
  }
  const {data,error}=await getServerSupabase().rpc('compra_receber_areias',{p_hash:hash,p_ficha:ficha});
  if(error) return res.status(503).json({success:false,error:'Não foi possível confirmar o recebimento. Tente novamente.'});
  if(data !== true) {
    // Pode ser a segunda tentativa de uma ficha que já chegou (a primeira resposta se perdeu): não pedir link novo.
    const aberto=await getServerSupabase().rpc('compra_abrir_convite',{p_token_hash:hash});
    const convite=Array.isArray(aberto.data)?aberto.data[0]:aberto.data;
    if(!aberto.error&&convite?.ja_enviado===true) return res.status(409).json({success:false,code:'ja_recebida',error:'Sua ficha já foi recebida pela Sonho & Mar. Se quiser mudar algum dado, fale com a equipe.'});
    if(!aberto.error&&convite?.expira_em) return res.status(409).json({success:false,code:'nao_recebida',error:'Não foi possível receber a ficha. Confira a unidade ou fale com a equipe da Sonho & Mar.'});
    return res.status(409).json(INDISPONIVEL);
  }
  // O aviso à equipe nunca desfaz nem atrasa muito o recebimento: falha só fica no registro.
  await avisarFichaRecebida(hash, ficha, req);
  return res.status(200).json({success:true});
}
export default rota(handler,{metodos:['POST'],exigirOrigin:true,limiteBytes:20*1024,campos});
