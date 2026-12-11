export function Marca({ claro = false }: { claro?: boolean }) {
  return (
    <div className="leading-tight">
      <div className={`font-display text-xl font-semibold ${claro ? 'text-creme' : 'text-atlantico'}`}>Sonho &amp; Mar</div>
      <div className={`text-[10px] uppercase tracking-[0.25em] ${claro ? 'text-areia' : 'text-oceano'}`}>Compra na planta</div>
    </div>
  );
}
