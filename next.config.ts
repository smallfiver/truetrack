import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Só vale no desenvolvimento: deixa abrir o painel local também por 127.0.0.1 (sem o cookie de sessão do localhost),
  // para conferir as páginas públicas como visitante.
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
