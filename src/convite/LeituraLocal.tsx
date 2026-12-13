import { useEffect, useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';
import { ACEITOS, conferirAnexos } from '../../lib/documentos/triagem';
import { extrair, type Sugestoes } from '../../lib/documentos/extrair';
import { lerCampo, type ChaveCampo, type Ficha, type TipoDocumento } from './tipos';
import { rotuloCampo, type DefinicaoDocumento } from './rotulos';

export function LeituraLocal({ ficha, opcoes, aplicar }: {
  ficha: Ficha; opcoes: DefinicaoDocumento[]; aplicar: (s: Sugestoes) => void;
}) {
  const [tipo, escolher] = useState<TipoDocumento>('foto_titular');
  const ativo = opcoes.find(o => o.tipo === tipo) ?? opcoes[0];
  const cpf = ativo.dono === 'conjuge' ? ficha.conjuge.cpf : ficha.titular.cpf;
  const [ocupado, ocupar] = useState(false);
  const [aviso, avisar] = useState('');
  const [sugestoes, mostrar] = useState<Sugestoes>({});
  const [aceitas, selecionar] = useState<Sugestoes>({});
  const atual = useRef<AbortController | null>(null);
  function limpar() {
    atual.current?.abort();
    atual.current = null;
    ocupar(false); mostrar({}); selecionar({}); avisar('');
  }
  useEffect(() => {
    limpar();
    return () => atual.current?.abort();
  }, [ativo.tipo, cpf]);

  async function ler(arquivos: File[]) {
    limpar();
    const tarefa = new AbortController();
    atual.current = tarefa;
    ocupar(true);
    const tempo = window.setTimeout(() => {
      if (atual.current !== tarefa) return;
      limpar(); avisar('A leitura demorou demais. Tente uma página por vez ou digite os dados.');
    }, 90000);
    try {
      const erro = await conferirAnexos(arquivos);
      if (tarefa.signal.aborted) return;
      if (erro) { avisar(erro); return; }
      const { textoLocal } = await import('./leitorLocal');
      const texto = await textoLocal(arquivos, tarefa.signal);
      if (tarefa.signal.aborted) return;
      let dados: Sugestoes;
      try { dados = extrair(ativo.tipo, texto, cpf); }
      catch { avisar('Os CPFs não conferem. Confira a pessoa e os documentos selecionados.'); return; }
      mostrar(dados);
      avisar(Object.keys(dados).length ? 'Compare com o original e marque os campos que deseja usar.' :
        'Não encontrei campos seguros para sugerir. Tente uma foto mais nítida ou digite os dados.');
    } catch (e) {
      if (!tarefa.signal.aborted) avisar(e instanceof RangeError ? 'Selecione até seis páginas ou uma imagem menor.' :
        'Não foi possível ler. Tente JPG, PNG ou PDF sem senha, ou preencha manualmente.');
    } finally {
      window.clearTimeout(tempo);
      if (atual.current === tarefa) { ocupar(false); atual.current = null; }
    }
  }

  const itens = Object.entries(sugestoes) as [ChaveCampo, string][];
  return <details className="mb-6 rounded-2xl border border-mare/35 bg-white p-4 text-sm text-atlantico"
    onToggle={e => { if (!e.currentTarget.open) limpar(); }}>
    <summary className="cursor-pointer font-semibold"><ScanLine size={17} className="mr-2 inline"/>Preencher a partir de um documento</summary>
    <p className="my-3 text-slate-600">Leitura opcional no seu aparelho. O arquivo não é enviado nem fica anexado à ficha. A primeira leitura de foto baixa o leitor em português.</p>
    <label className="block font-semibold">Documento para leitura
      <select className="my-2 block w-full rounded-lg border border-nevoa/50 p-2 text-base font-normal"
        value={ativo.tipo} onChange={e => escolher(e.target.value as TipoDocumento)}>
        {opcoes.map(o => <option value={o.tipo} key={o.tipo}>{o.titulo}{o.dono === 'conjuge' && o.tipo !== 'casamento' ? ' · cônjuge' : ''}</option>)}
      </select>
    </label>
    <p className="text-xs text-slate-600">JPG, PNG, WebP, HEIC compatível ou PDF. Até 6 páginas e 8 MB por arquivo.</p>
    <input aria-label="Ler arquivo no aparelho" type="file" multiple accept={ACEITOS} disabled={ocupado}
      className="my-3 block w-full text-xs file:mr-2 file:rounded-full file:bg-atlantico file:px-4 file:py-2 file:text-white"
      onChange={e => {
        const arquivos = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (arquivos.length) void ler(arquivos);
      }}/>
    <p role="status">{ocupado ? 'Lendo no aparelho…' : aviso}</p>
    {itens.map(([chave, valor]) => {
      const preenchido = !!lerCampo(ficha, chave).trim();
      return <label key={chave} className="mt-2 flex items-center gap-3 break-words rounded-lg bg-creme p-3">
        <input type="checkbox" disabled={preenchido} checked={!preenchido && !!aceitas[chave]}
          onChange={e => selecionar({ ...aceitas, [chave]: e.target.checked ? valor : undefined })}/>
        <span className="min-w-0">{rotuloCampo(chave)} · <strong>{chave.endsWith('nascimento') ? valor.split('-').reverse().join('/') : valor}</strong>
          {preenchido && <small className="block">Campo já preenchido. Mantivemos seu valor.</small>}</span>
      </label>;
    })}
    <div className="mt-3 flex flex-wrap items-center gap-3">
      {!!itens.length && <button type="button" className="rounded-full bg-oceano px-4 py-2 text-white disabled:opacity-50"
        disabled={!itens.some(([k]) => aceitas[k] && !lerCampo(ficha, k).trim())}
        onClick={() => { aplicar(aceitas); limpar(); avisar('Dados aplicados. Confira os campos na ficha.'); }}>Usar campos marcados</button>}
      {(ocupado || itens.length > 0) && <button type="button" className="underline" onClick={limpar}>{ocupado ? 'Cancelar leitura' : 'Descartar sugestões'}</button>}
    </div>
  </details>;
}
