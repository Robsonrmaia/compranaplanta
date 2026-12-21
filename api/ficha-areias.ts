import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { chaveIp, obterLimiteStore, REGRAS_CONVITE } from '../lib/server/limite.js';
import { codigoValido, hashConvite, hashToken, tokenComFormatoValido } from '../lib/server/convites.js';
import { pendenciasAreias } from '../lib/server/areias-obrigatorios.js';
import { conferenciaAreias } from '../lib/server/areias-conferencia.js';
import { avisarFichaRecebida } from '../lib/server/aviso-ficha.js';

const pessoas = 'nome escolaridade estado nacionalidade naturalidade nascimento regime rg orgaoEmissor cpf profissao renda empresa admissao banco ag conta logradouro numero complemento bairro cep cidade telefone whatsapp email'.split(' ');
const campos = ['token','codigo','confirmacao','unidade','torre','gerente','corretor','hora','meio','destino','extrahora','extrameio','extradestino','obs','dia','local','data',
  ...['titular.', 'conjuge.'].flatMap(p=>pessoas.map(c=>p+c)),
  ...Array.from({length:12},(_,i)=>[1,2,4].map(j=>'r'+i+'c'+j)).flat()];
const INDISPONIVEL = { success:false, error:'Confira seu convite, código e unidade. Se já enviou, consulte a equipe.' };
async function handler(req: any, res: any) {
  const { token, codigo } = req.body;
  if (!tokenComFormatoValido(token) || !codigoValido(codigo)) return res.status(404).json(INDISPONIVEL);

  try {
    const store = obterLimiteStore();
    const r = REGRAS_CONVITE.porIp;
    const consumo = await store.consumir(chaveIp('convite', req), r.limite, r.janelaSeg, r.bloqueioSeg, r.bloqueioMaxSeg);
    // O teto por convite permanece mesmo se o endereço de origem mudar.
    const limite = consumo.permitido
      ? await store.consumir('cnp:codigo:' + hashToken(token), 5, 900, 900, 14400)
      : consumo;
    if (!limite.permitido) {
      res.setHeader('Retry-After', String(Math.max(1, limite.retryAfter)));
      return res.status(429).json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos.' });
    }
  } catch (e) {
    const diagnostico = logErro('convite limitador', e);
    return res.status(503).json({ success: false, error: 'Convite indisponível no momento. Tente novamente em instantes.', diagnostico });
  }

  const hash = hashConvite(token, codigo);

  const {token: _token, codigo: _codigo, ...ficha} = req.body;
  if (Object.values(ficha).some(v=>typeof v !== 'string') || ficha.confirmacao !== 'sim' ||
      !ficha['titular.nome']?.trim() || !/^\d{11}$/.test((ficha['titular.cpf']||'').replace(/[.\s-]/g,'')) ||
      !/^\d{10,13}$/.test((ficha['titular.whatsapp']||'').replace(/\D/g,''))) {
    return res.status(400).json({success:false,error:'Confira nome, CPF, celular com DDD e confirmação.'});
  }
  for (let i=0;i<12;i++) {
    const qtd=ficha['r'+i+'c1'], valor=ficha['r'+i+'c2'];
    if ((valor && (!/^[1-9]\d{0,3}$/.test(qtd||'') || !/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(valor))) ||
        (!valor && (ficha['r'+i+'c4'] || Number(qtd)>1 || (qtd && i>=5 && i<=8)))) {
      return res.status(400).json({success:false,error:'Revise as condições de pagamento.'});
    }
  }
  const faltam = pendenciasAreias(ficha);
  if (faltam.length) {
    return res.status(400).json({success:false,code:'dados_incompletos',faltam,
      error:'Antes de enviar, preencha: '+faltam.slice(0,6).join(', ')+(faltam.length>6?' e mais '+(faltam.length-6)+'.':'.')});
  }
  const pontos = conferenciaAreias(ficha);
  if (pontos.length) {
    return res.status(400).json({success:false,code:'dados_incoerentes',pontos,
      error:'Antes de enviar, corrija: '+pontos.slice(0,4).map(x=>x.texto).join('; ')+(pontos.length>4?' e mais '+(pontos.length-4)+'.':'.')});
  }
  const {data,error}=await getServerSupabase().rpc('compra_receber_areias',{p_hash:hash,p_ficha:ficha});
  if(error) return res.status(503).json({success:false,error:'Não foi possível confirmar o recebimento. Tente novamente.'});
  if(data !== true) return res.status(409).json(INDISPONIVEL);
  // O aviso à equipe nunca desfaz nem atrasa muito o recebimento: falha só fica no registro.
  await avisarFichaRecebida(hash, ficha, req);
  return res.status(200).json({success:true});
}
export default rota(handler,{metodos:['POST'],exigirOrigin:true,limiteBytes:20*1024,campos});
