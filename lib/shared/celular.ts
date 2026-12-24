/** Celular brasileiro só com DDD e número, sem 55 nem zero na frente: "(073) 98888-0001" vira "73988880001". */
export function celularBr(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  return d.replace(/^0+/, '');
}
/** O pedido de assinatura vai pelo WhatsApp: precisa ser celular, com DDD e o 9. A página da ficha tem a mesma regra. */
export const celularValido = (v: unknown) => /^[1-9]\d9\d{8}$/.test(celularBr(v));
