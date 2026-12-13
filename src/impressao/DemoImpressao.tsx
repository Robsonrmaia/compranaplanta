import { useState } from 'react';
import { fichaVazia, gravarCampo } from '../convite/tipos';
import { CONVITE_DEMO, LEITURA_DEMO } from '../convite/demo';
import { montarFicha, type Modelo } from './modelos';
import './impressao.css';

function exemplo() {
  let ficha = fichaVazia();
  for (const dados of Object.values(LEITURA_DEMO)) {
    for (const [chave, valor] of Object.entries(dados)) {
      ficha = gravarCampo(ficha, chave as Parameters<typeof gravarCampo>[1], valor);
    }
  }
  Object.assign(ficha.titular, { nome: 'Mariana Costa Lima', cpf: '000.000.000-00', email: 'mariana@example.com', whatsapp: '(73) 90000-0000' });
  Object.assign(ficha.conjuge, { nome: 'Rafael Souza Lima', cpf: '111.111.111-11' });
  return ficha;
}
const base = exemplo();
const titulos = { cadastro: 'Ficha cadastral', reserva: 'Ficha de interesse' };

export default function DemoImpressao() {
  const [modelo, definir] = useState<Modelo>('cadastro');
  const [casado, casal] = useState(true);
  const [unidade, selecionar] = useState('Apartamento 302');
  const [mensagem, avisar] = useState('');
  const { blocos, faltas } = montarFicha({ ...base, estadoCivil: casado ? 'casado' : 'solteiro' }, {
    empreendimento: CONVITE_DEMO.empreendimento, unidade, pagamento: 'Entrada de 10% e saldo financiado na entrega (simulação)',
  }, modelo);
  const copiar = async () => {
    const texto = ['DEMONSTRAÇÃO • DADOS FICTÍCIOS', titulos[modelo], ...blocos.map(b =>
      b.titulo + '\n' + b.campos.map(c => c.rotulo + ': ' + (c.valor || '—')).join('\n'))].join('\n\n');
    try { await navigator.clipboard.writeText(texto); avisar('Dados do modelo copiados.'); }
    catch { avisar('Selecione o texto da ficha para copiar manualmente.'); }
  };
  return <main className="impressao">
    <aside onChange={() => avisar('')}>
      <div className="marca">Sonho &amp; Mar</div>
      <p className="legenda">COMPRA NA PLANTA</p>
      <h1>Prévia de impressão</h1>
      <p>Alterne entre dois modelos ilustrativos da mesma venda. Use apenas os dados fictícios deste exemplo.</p>
      <label>Modelo<select value={modelo} onChange={e => definir(e.target.value as Modelo)}>
        <option value="cadastro">Cadastro completo</option><option value="reserva">Interesse resumido</option>
      </select></label>
      <label>Unidade<select value={unidade} onChange={e => selecionar(e.target.value)}>
        <option>Apartamento 302</option><option>Apartamento 304</option><option value="">Ainda não definida</option>
      </select></label>
      {modelo === 'cadastro' && <label>Estado civil<select value={casado ? 'casado' : 'solteiro'} onChange={e => casal(e.target.value === 'casado')}>
        <option value="casado">Casado(a)</option><option value="solteiro">Solteiro(a)</option>
      </select></label>}
      <p role="status">{faltas.length ? 'Preencha antes de imprimir — ' + faltas.join(', ') : mensagem || 'Campos do modelo preenchidos. Confira a prévia.'}</p>
      <button disabled={!!faltas.length} onClick={() => window.print()}>Imprimir ou salvar PDF</button>
      <button disabled={!!faltas.length} onClick={copiar}>Copiar dados da ficha</button>
    </aside>
    <article>
      <header><div><p className="legenda">SONHO &amp; MAR  /  IMÓVEIS</p><h2>{titulos[modelo]}</h2></div><span>DEMONSTRAÇÃO<br/>DADOS FICTÍCIOS</span></header>
      {faltas.length > 0 && <strong>RASCUNHO • Dados pendentes</strong>}
      {blocos.map(({ titulo, campos }, i) => <section key={titulo}>
        <h3><b>0{i+1}</b> {titulo}</h3>
        <dl>{campos.map(c => <div key={c.chave} className={c.falta ? 'falta' : ''} style={{ gridColumn: 'span ' + c.largura }}>
          <dt>{c.rotulo}</dt><dd>{c.valor || (c.falta ? 'Pendente' : '—')}</dd>
        </div>)}</dl>
      </section>)}
      <footer><div>Local e data</div><div>Assinatura do interessado</div></footer>
      <small>Modelo ilustrativo da Sonho &amp; Mar • Sem validade comercial • Não é o formulário oficial da construtora.</small>
    </article>
  </main>;
}
