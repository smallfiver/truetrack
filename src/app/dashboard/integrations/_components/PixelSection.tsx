'use client';

import { Plus, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Toggle } from './Toggle';

interface PixelSectionProps {
  pixels: any[];
  setPixels: (pixels: any) => void;
  setShowAddPixel: (show: boolean) => void;
}

export function PixelSection({
  pixels,
  setPixels,
  setShowAddPixel,
}: PixelSectionProps) {
  return (
    <div className="space-y-4">
      <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/6 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-200">Pixels de Rastreamento</h2>
            <p className="text-xs text-zinc-500 mt-0.5">Utilize pixels para aumentar a inteligência das campanhas</p>
          </div>
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setShowAddPixel(true)}>Adicionar Pixel</Button>
        </div>
        <div className="divide-y divide-white/6">
          {pixels.map((px) => (
            <div key={px.id} className="px-5 py-4 flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-zinc-200">{px.name}</p>
                <div className="flex items-center gap-3 mt-0.5">
                  <span className="text-xs text-zinc-500">Tipo: {px.type}</span>
                  <span className="text-zinc-700">·</span>
                  <span className="text-xs text-zinc-500">Produto: {px.product}</span>
                </div>
              </div>
              <Toggle enabled={px.status} onChange={() => setPixels((prev: any[]) => prev.map((p) => p.id === px.id ? { ...p, status: !p.status } : p))} />
              <button className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-300 hover:bg-white/8 cursor-pointer">
                <Settings2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
