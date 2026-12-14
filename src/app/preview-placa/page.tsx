import { PlacaDePremiacao } from '@/components/dashboard/PlacaDePremiacao';

// Página temporária só pra visualizar a placa de premiação isolada, sem
// precisar logar. Remover depois que decidirmos onde ela mora de verdade.
export default function PreviewPlacaPage() {
  return (
    <div className="min-h-screen bg-[#0a0b0c] flex items-center justify-center p-8">
      <PlacaDePremiacao valor={1_000_000} />
    </div>
  );
}
