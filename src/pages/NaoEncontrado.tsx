import { Marca } from '../Marca';

export default function NaoEncontrado() {
  return (
    <main className="min-h-screen grid place-items-center p-6">
      <div className="max-w-sm text-center space-y-4">
        <div className="flex justify-center"><Marca /></div>
        <h1 className="font-display text-2xl text-atlantico">Link não encontrado</h1>
        <p className="text-sm text-slate-600">Confira o link que você recebeu ou fale com a Sonho &amp; Mar Imóveis pelo WhatsApp (73) 99816-7532.</p>
      </div>
    </main>
  );
}
