// Gera um logo novo com IA (Pollinations.ai — gratuito, sem chave) para variar a identidade visual entre contas.
// Best-effort: se a geração falhar ou demorar, quem chamou decide seguir sem logo novo (nunca trava a subida por isto).
const BASE = 'https://image.pollinations.ai/prompt';
const TAMANHO = 1200; // quadrado, o que os anúncios Demand Gen aceitam sem recortar

/** Baixa um logo gerado por IA e devolve em base64, pronto para subir como asset do Google Ads. */
export async function gerarLogoIA(descricaoOferta: string): Promise<string> {
  const prompt = `minimal flat logo icon for a ${descricaoOferta.slice(0, 200)} brand, simple shapes, no text, no words, no letters, clean vector style, centered, solid background`;
  const seed = Date.now() % 2_000_000_000; // Pollinations recusa seed > int32 (2147483647); Date.now() sozinho passa do limite
  const url = `${BASE}/${encodeURIComponent(prompt)}?width=${TAMANHO}&height=${TAMANHO}&nologo=true&seed=${seed}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!r.ok) throw new Error(`Pollinations respondeu ${r.status} ao gerar o logo.`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length < 1000) throw new Error('Imagem gerada vazia ou inválida.');
  return bytes.toString('base64');
}
