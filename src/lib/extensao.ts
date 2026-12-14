import { timingSafeEqual } from 'node:crypto';
import { NextRequest } from 'next/server';
import { d1Query } from '@/lib/d1';

// A extensão do AdsPower não tem o login do painel: usa um token próprio, guardado em kv_config (chave EXTENSAO_TOKEN).
// Só serve para as duas rotas /api/extensao/* (listar produtos/gestores e ligar uma conta recém-conectada a um produto).
export async function extensaoAutorizada(request: NextRequest): Promise<boolean> {
  const enviado = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!enviado) return false;
  const rows = await d1Query("SELECT value FROM kv_config WHERE key = 'EXTENSAO_TOKEN'").catch(() => [] as any[]);
  const esperado = String(rows[0]?.value || '');
  if (esperado.length < 24) return false;   // sem token configurado, a extensão fica desligada
  const a = Buffer.from(enviado), b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
