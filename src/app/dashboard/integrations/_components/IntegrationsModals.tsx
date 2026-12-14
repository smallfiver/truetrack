'use client';

import { CheckCircle, Copy, Webhook } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { WebhookPlatform } from '@/types';
import { platformInfo, platformGuide } from './types';
import { ModalTokenMeta } from '@/components/dashboard/integracoes/ModalTokenMeta';

// Extend platformOptions in types or define here
const extendedPlatformOptions = Object.entries(platformInfo).map(([value, info]) => ({
  value,
  label: info.name,
}));

interface IntegrationsModalsProps {
  showAdd: boolean;
  setShowAdd: (show: boolean) => void;
  newPlatform: string;
  setNewPlatform: (platform: string) => void;
  handleCreateWebhook: () => Promise<void>;
  createdWebhook: { url: string; platform: WebhookPlatform } | null;
  setCreatedWebhook: (webhook: any) => void;
  copied: string | null;
  handleCopy: (text: string, id: string) => Promise<void>;
  showTokenModal: boolean;
  setShowTokenModal: (show: boolean) => void;
  tokenInput: string;
  setTokenInput: (input: string) => void;
  tokenLoading: boolean;
  tokenError: string | null;
  handleConnectToken: () => Promise<void>;
  showAddPixel: boolean;
  setShowAddPixel: (show: boolean) => void;
  newPixel: { name: string; type: string; product: string };
  setNewPixel: (pixel: any) => void;
  setPixels: (pixels: any) => void;
  utmModal: any;
  setUtmModal: (modal: any) => void;
}

export function IntegrationsModals({
  showAdd,
  setShowAdd,
  newPlatform,
  setNewPlatform,
  handleCreateWebhook,
  createdWebhook,
  setCreatedWebhook,
  copied,
  handleCopy,
  showTokenModal,
  setShowTokenModal,
  tokenInput,
  setTokenInput,
  tokenLoading,
  tokenError,
  handleConnectToken,
  showAddPixel,
  setShowAddPixel,
  newPixel,
  setNewPixel,
  setPixels,
  utmModal,
  setUtmModal,
}: IntegrationsModalsProps) {
  return (
    <>
      {/* UTM code modal */}
      {utmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setUtmModal(null)}
        >
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div
            className="relative bg-[#283046] border border-white/12 rounded-2xl p-6 w-full max-w-md shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-5">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold flex-shrink-0"
                style={{ background: utmModal.badgeColor + '22', color: utmModal.badgeColor }}
              >
                {utmModal.badgeLetter}
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-100">
                  Copie o código de UTMs do {utmModal.name.replace('Código de UTMs do ', '')} apropriado
                </p>
                <p className="text-xs text-zinc-500">para a sua plataforma de vendas:</p>
              </div>
              <button
                onClick={() => setUtmModal(null)}
                className="ml-auto w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-300 hover:bg-white/8 transition-all cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2.5">
              {utmModal.codes.map((c: any) => (
                <div key={c.label} className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-zinc-300">{c.label}</span>
                  <button
                    onClick={() => handleCopy(c.code, `${utmModal.id}-${c.label}`)}
                    className="flex items-center gap-1.5 px-4 h-8 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-all cursor-pointer flex-shrink-0"
                  >
                    {copied === `${utmModal.id}-${c.label}` ? <><CheckCircle className="w-3.5 h-3.5" />Copiado!</> : <><Copy className="w-3.5 h-3.5" />Copiar</>}
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-4 bg-[#161D31]/80 border border-white/8 rounded-xl p-3 font-mono text-xs text-zinc-400 break-all leading-relaxed">
              {utmModal.codes[0].code}
            </div>

            <p className="mt-3 text-xs text-zinc-500">
              Utiliza cloaker?{' '}
              <a href="#" className="text-blue-400 hover:underline">clique aqui</a>
              {' '}para verificar como configurar os parâmetros juntamente aos cloakers.
            </p>
          </div>
        </div>
      )}

      {/* Meta Token Modal */}
      <ModalTokenMeta aberto={showTokenModal} onFechar={() => setShowTokenModal(false)} token={tokenInput} setToken={setTokenInput} carregando={tokenLoading} erro={tokenError} onConectar={handleConnectToken} />

      {/* Add pixel modal */}
      <Modal
        open={showAddPixel}
        onClose={() => setShowAddPixel(false)}
        title="Adicionar Pixel"
        description="Configure um novo pixel de rastreamento para suas campanhas."
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowAddPixel(false)}>Cancelar</Button>
            <Button onClick={() => {
              if (newPixel.name) {
                setPixels((prev: any[]) => [...prev, { id: `px${Date.now()}`, name: newPixel.name, type: newPixel.type, product: newPixel.product || 'Qualquer', status: true }]);
                setNewPixel({ name: '', type: 'Google', product: '' });
                setShowAddPixel(false);
              }
            }}>Adicionar</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nome do pixel"
            placeholder="Ex: Google Ads – Conversão Principal"
            value={newPixel.name}
            onChange={(e) => setNewPixel((p: any) => ({ ...p, name: e.target.value }))}
            required
          />
          <Select
            label="Tipo de plataforma"
            value={newPixel.type}
            onChange={(e) => setNewPixel((p: any) => ({ ...p, type: e.target.value }))}
            options={[
              { value: 'Google', label: 'Google Ads' },
              { value: 'Meta', label: 'Meta (Facebook/Instagram)' },
              { value: 'TikTok', label: 'TikTok Ads' },
              { value: 'Outro', label: 'Outro' },
            ]}
          />
          <Input
            label="Produto (opcional)"
            placeholder="Ex: PD1 ou deixe em branco para Qualquer"
            value={newPixel.product}
            onChange={(e) => setNewPixel((p: any) => ({ ...p, product: e.target.value }))}
          />
        </div>
      </Modal>

      {/* Add webhook modal */}
      <Modal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        title="Nova Integração de Webhook"
        description="Escolha a plataforma e um webhook será gerado automaticamente."
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowAdd(false)}>Cancelar</Button>
            <Button onClick={() => void handleCreateWebhook()}>Criar Webhook</Button>
          </>
        }
      >
        <Select
          label="Plataforma de venda"
          value={newPlatform}
          onChange={(e) => setNewPlatform(e.target.value)}
          options={extendedPlatformOptions}
        />
      </Modal>

      {/* Webhook created success modal */}
      {createdWebhook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setCreatedWebhook(null)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div
            className="relative bg-[#283046] border border-white/12 rounded-2xl p-6 w-full max-w-lg shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-5">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold flex-shrink-0"
                style={{
                  background: platformInfo[createdWebhook.platform].color + '25',
                  color: platformInfo[createdWebhook.platform].color,
                }}
              >
                {platformInfo[createdWebhook.platform].initials}
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-[#28C76F]" />
                  <p className="text-sm font-semibold text-zinc-100">Webhook criado com sucesso!</p>
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">{platformInfo[createdWebhook.platform].name}</p>
              </div>
              <button
                onClick={() => setCreatedWebhook(null)}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-300 hover:bg-white/8 transition-all cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs font-medium text-zinc-400 mb-2">URL do webhook — copie e cole na sua plataforma:</p>
            <div className="bg-[#161D31]/80 border border-[#E4E6EB]/30 rounded-xl p-3 mb-4 relative group">
              <p className="font-mono text-xs text-[#E4E6EB] break-all leading-relaxed select-all pr-8">
                {createdWebhook.url}
              </p>
            </div>
            <div className="flex gap-2 mb-5">
              <button
                onClick={() => handleCopy(createdWebhook.url, 'created-wh')}
                className="flex-1 flex items-center justify-center gap-2 h-10 rounded-xl bg-[#005AE3] hover:bg-[#005AE3]/90 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {copied === 'created-wh'
                  ? <><CheckCircle className="w-4 h-4" /> Copiado!</>
                  : <><Copy className="w-4 h-4" /> Copiar URL</>}
              </button>
              <button
                onClick={() => setCreatedWebhook(null)}
                className="px-5 h-10 rounded-xl border border-white/10 text-sm text-zinc-400 hover:text-zinc-200 hover:bg-white/5 transition-all cursor-pointer"
              >
                Fechar
              </button>
            </div>

            <div className="bg-blue-500/8 border border-blue-500/20 rounded-xl p-4">
              <p className="text-xs font-semibold text-blue-300 mb-1.5 flex items-center gap-1.5">
                <Webhook className="w-3.5 h-3.5" /> Como configurar na {platformInfo[createdWebhook.platform].name}:
              </p>
              <p className="text-xs text-zinc-400">{platformGuide[createdWebhook.platform]}</p>
              <p className="text-xs text-zinc-500 mt-2">
                Após configurar, faça uma venda de teste — ela aparecerá automaticamente no TrueTrack.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
