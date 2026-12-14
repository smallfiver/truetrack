// Mercados para clonar uma campanha: país (geo target constant do Google) + idioma (language constant) + como a IA deve escrever a tradução.
// Os ids são os oficiais da API do Google Ads (país = geoTargetConstants/<id>, idioma = languageConstants/<id>). A rota confere o país no Google antes de criar.
export type Mercado = { codigo: string; rotulo: string; bandeira: string; geo: string; idioma: string; idiomaNome: string };
export const MERCADOS: Mercado[] = [
  { codigo: 'BR', rotulo: 'Brasil', bandeira: '🇧🇷', geo: '2076', idioma: '1014', idiomaNome: 'português do Brasil' },
  { codigo: 'PT', rotulo: 'Portugal', bandeira: '🇵🇹', geo: '2620', idioma: '1014', idiomaNome: 'português de Portugal' },
  { codigo: 'US', rotulo: 'Estados Unidos', bandeira: '🇺🇸', geo: '2840', idioma: '1000', idiomaNome: 'inglês americano' },
  { codigo: 'GB', rotulo: 'Reino Unido', bandeira: '🇬🇧', geo: '2826', idioma: '1000', idiomaNome: 'inglês britânico' },
  { codigo: 'CA', rotulo: 'Canadá (inglês)', bandeira: '🇨🇦', geo: '2124', idioma: '1000', idiomaNome: 'inglês' },
  { codigo: 'AU', rotulo: 'Austrália', bandeira: '🇦🇺', geo: '2036', idioma: '1000', idiomaNome: 'inglês' },
  { codigo: 'IT', rotulo: 'Itália', bandeira: '🇮🇹', geo: '2380', idioma: '1004', idiomaNome: 'italiano' },
  { codigo: 'FR', rotulo: 'França', bandeira: '🇫🇷', geo: '2250', idioma: '1002', idiomaNome: 'francês' },
  { codigo: 'DE', rotulo: 'Alemanha', bandeira: '🇩🇪', geo: '2276', idioma: '1001', idiomaNome: 'alemão' },
  { codigo: 'ES', rotulo: 'Espanha', bandeira: '🇪🇸', geo: '2724', idioma: '1003', idiomaNome: 'espanhol da Espanha' },
  { codigo: 'MX', rotulo: 'México', bandeira: '🇲🇽', geo: '2484', idioma: '1003', idiomaNome: 'espanhol mexicano' },
  { codigo: 'AR', rotulo: 'Argentina', bandeira: '🇦🇷', geo: '2032', idioma: '1003', idiomaNome: 'espanhol argentino' },
  { codigo: 'CO', rotulo: 'Colômbia', bandeira: '🇨🇴', geo: '2170', idioma: '1003', idiomaNome: 'espanhol colombiano' },
  { codigo: 'CL', rotulo: 'Chile', bandeira: '🇨🇱', geo: '2152', idioma: '1003', idiomaNome: 'espanhol chileno' },
  { codigo: 'PE', rotulo: 'Peru', bandeira: '🇵🇪', geo: '2604', idioma: '1003', idiomaNome: 'espanhol peruano' },
];
export const achaMercado = (codigo: unknown): Mercado | null => MERCADOS.find((m) => m.codigo === String(codigo || '').toUpperCase()) || null;
