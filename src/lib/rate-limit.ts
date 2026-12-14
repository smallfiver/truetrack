/**
 * Rate limiting via Upstash Redis.
 * Se as env vars UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN não estiverem
 * configuradas, todas as funções retornam { success: true } (sem limite).
 * Adicione as env vars no Vercel para ativar.
 */

let loginRateLimitFn:   ((key: string) => Promise<{ success: boolean; limit: number; remaining: number }>) | null = null;
let registerRateLimitFn:((key: string) => Promise<{ success: boolean; limit: number; remaining: number }>) | null = null;
let webhookRateLimitFn: ((key: string) => Promise<{ success: boolean; limit: number; remaining: number }>) | null = null;
let syncRateLimitFn:    ((key: string) => Promise<{ success: boolean; limit: number; remaining: number }>) | null = null;

const noop = async () => ({ success: true, limit: 999, remaining: 999 });

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  // Lazy-import para evitar erro de build quando as vars não existem
  const { Ratelimit } = require('@upstash/ratelimit');
  const { Redis }     = require('@upstash/redis');

  const redis = Redis.fromEnv();

  const login    = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(5,  '15 m'), prefix: 'rl:login'   });
  const register = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(3,  '1 h'),  prefix: 'rl:register'});
  const webhook  = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(120,'1 m'),  prefix: 'rl:webhook' });
  const sync     = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(1,  '3 m'),  prefix: 'rl:sync'    });

  loginRateLimitFn    = (key) => login.limit(key);
  registerRateLimitFn = (key) => register.limit(key);
  webhookRateLimitFn  = (key) => webhook.limit(key);
  syncRateLimitFn     = (key) => sync.limit(key);
}

export const loginRateLimit    = loginRateLimitFn    ?? noop;
export const registerRateLimit = registerRateLimitFn ?? noop;
export const webhookRateLimit  = webhookRateLimitFn  ?? noop;
export const syncRateLimit     = syncRateLimitFn     ?? noop;

/** Retorna 429 response ou null (se permitido) */
export function rateLimitResponse(result: { success: boolean; limit: number; remaining: number }, retryAfterSec = 60): Response | null {
  if (result.success) return null;
  const { NextResponse } = require('next/server');
  return NextResponse.json(
    { error: 'Muitas tentativas. Aguarde alguns minutos.' },
    {
      status: 429,
      headers: {
        'Retry-After':            String(retryAfterSec),
        'X-RateLimit-Limit':      String(result.limit),
        'X-RateLimit-Remaining':  String(result.remaining),
      },
    }
  );
}
