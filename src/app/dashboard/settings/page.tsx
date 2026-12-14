'use client';

import { useState, useEffect, Suspense, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Eye, EyeOff, LockOpen, SquarePen } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth } from '@/lib/auth';
import { btnPrimario, btnContorno, card } from '@/lib/ui';
import { campoUtmify } from '@/components/dashboard/integracoes/Abas';

export default function SettingsPage() {
  return <Suspense fallback={null}><Settings /></Suspense>;
}

// Cartão da UTMify em Minha conta/Assinatura: título 18px peso 500, linha divisória, corpo.
function Cartao({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${card} !p-0`}>
      <div className="flex items-center gap-2 px-5 py-4 border-b border-[#3b4253]">
        <h2 className="flex-1 text-lg font-medium text-[#d0d2d6]">{titulo}</h2>
        {acao}
      </div>
      <div className="p-5 space-y-4 text-sm text-[#b4b7bd]">{children}</div>
    </section>
  );
}

const rotulo = 'block text-[12px] font-medium text-[#d0d2d6] mb-1.5';
const campoFixo = `${campoUtmify} disabled:opacity-100 disabled:cursor-default`;
const nomePlano = (p: string) => (p ? p[0].toUpperCase() + p.slice(1) : '');

function CampoSenha({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  const [ver, setVer] = useState(false);
  return (
    <label className="block">
      <span className={rotulo}>{label}</span>
      <span className="relative block">
        <input type={ver ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${campoUtmify} pr-10`} />
        <button type="button" onClick={() => setVer(!ver)} aria-label={ver ? 'Esconder senha' : 'Mostrar senha'} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#b4b7bd] hover:text-white cursor-pointer">
          {ver ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
        </button>
      </span>
    </label>
  );
}

// "Minha conta" no desenho da UTMify (lido em 09/11/2026): Detalhes da conta, Trocar senha, 2FA,
// notificações e idioma. ?aba=billing (link "Assinatura" do menu) abre a tela de Assinatura.
// Só aparece o que funciona: nome e empresa salvam; senha troca; o resto aponta para onde é configurado.
function Settings() {
  const assinatura = useSearchParams().get('aba') === 'billing';
  const [profile, setProfile] = useState({ name: '', email: '', company_name: '' });
  const [plan, setPlan] = useState<string>('');
  const [editando, setEditando] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const profileRes = await fetchAuth('/api/auth/profile').catch(() => null);
      if (profileRes?.ok) {
        const { profile: p } = await profileRes.json();
        setProfile({ name: p.name ?? '', company_name: p.company_name ?? '', email: p.email ?? '' });
        setPlan(p.plan ?? 'free');
      }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await fetchAuth('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: profile.name, company_name: profile.company_name }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setSaveMsg({ ok: false, text: d.error ?? 'Erro ao salvar perfil.' });
      } else {
        setSaveMsg({ ok: true, text: 'Dados salvos.' });
        setEditando(false);
      }
    } catch {
      setSaveMsg({ ok: false, text: 'Erro de conexão. Tente novamente.' });
    } finally {
      setSaving(false);
    }
  };

  // Mesmos requisitos que a UTMify lista; quem decide continua sendo o servidor.
  const requisitos: [string, boolean][] = [
    ['Entre 8 a 50 caracteres', newPassword.length >= 8 && newPassword.length <= 50],
    ['Pelo menos uma letra maiúscula', /[A-Z]/.test(newPassword)],
    ['Pelo menos um número', /\d/.test(newPassword)],
    ['Pelo menos um caractere especial', /[^A-Za-z0-9]/.test(newPassword)],
  ];
  const descartarSenha = () => { setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setPasswordMsg(null); };
  const handlePasswordChange = async () => {
    if (!newPassword || newPassword.length < 8) {
      setPasswordMsg({ type: 'error', text: 'A nova senha deve ter pelo menos 8 caracteres.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'As senhas não coincidem.' });
      return;
    }
    setPasswordSaving(true);
    setPasswordMsg(null);
    try {
      const res = await fetchAuth('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setPasswordMsg({ type: 'error', text: d.error ?? 'Erro ao atualizar senha.' });
      } else {
        setPasswordMsg({ type: 'success', text: 'Senha atualizada com sucesso!' });
        setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      }
    } catch {
      setPasswordMsg({ type: 'error', text: 'Erro ao atualizar senha. Tente novamente.' });
    } finally {
      setPasswordSaving(false);
    }
  };

  if (assinatura) {
    return (
      <div className="flex flex-col min-h-full">
        <TopBar title="Assinatura" subtitle="Plano, cobrança e faturas da conta" showDateFilter={false} />
        <div className="p-4 sm:p-6 space-y-6">
          <Cartao titulo={`Plano ${nomePlano(plan)}`}>
            <p>Este painel ainda não está ligado a um sistema de cobrança de plano: não há valor, renovação nem limite de uso para mostrar.</p>
          </Cartao>
          <div className="grid gap-6 lg:grid-cols-2 items-start">
            <Cartao titulo="Cobrança"><p>Sem cobrança integrada.</p></Cartao>
            <Cartao titulo="Histórico de Faturas"><p>Nenhuma fatura registrada neste painel.</p></Cartao>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Minha conta" subtitle="Use essa tela para seus dados, senha e avisos" showDateFilter={false} />

      <div className="p-4 sm:p-6 grid gap-6 lg:grid-cols-2 items-start">
        <div className="space-y-6">
          <Cartao titulo="Detalhes da conta" acao={
            <button onClick={() => { setEditando(!editando); setSaveMsg(null); }} aria-label="Editar dados" title="Editar dados" className={`cursor-pointer ${editando ? 'text-[#005AE3]' : 'text-[#b4b7bd] hover:text-white'}`}><SquarePen className="w-[22px] h-[22px]" /></button>
          }>
            <div className="grid gap-x-7 gap-y-4 sm:grid-cols-2">
              <label className="block"><span className={rotulo}>Nome</span><input value={profile.name} disabled={!editando} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} className={campoFixo} /></label>
              <label className="block"><span className={rotulo}>Empresa</span><input value={profile.company_name} disabled={!editando} onChange={(e) => setProfile((p) => ({ ...p, company_name: e.target.value }))} className={campoFixo} /></label>
              <label className="block"><span className={rotulo}>E-mail</span><input value={profile.email} disabled className={campoFixo} /></label>
              <label className="block"><span className={rotulo}>Plano</span><input value={nomePlano(plan)} disabled className={campoFixo} /></label>
            </div>
            {editando && (
              <div className="flex flex-wrap gap-3">
                <button onClick={() => setEditando(false)} className={`${btnContorno} min-w-[140px]`}>Descartar</button>
                <button onClick={() => void handleSave()} disabled={saving} className={`${btnPrimario} min-w-[140px]`}>{saving ? 'Salvando…' : 'Salvar'}</button>
              </div>
            )}
            {saveMsg && <p className={`text-[13px] ${saveMsg.ok ? 'text-[#28C76F]' : 'text-[#EA5455]'}`}>{saveMsg.text}</p>}
          </Cartao>

          <Cartao titulo="Trocar senha">
            <CampoSenha label="Senha atual" placeholder="Digite a senha atual" value={currentPassword} onChange={setCurrentPassword} />
            <CampoSenha label="Nova senha" placeholder="Digite a nova senha" value={newPassword} onChange={setNewPassword} />
            <CampoSenha label="Confirmar nova senha" placeholder="Digite a nova senha novamente" value={confirmPassword} onChange={setConfirmPassword} />
            <div>
              <p className="font-semibold text-[#d0d2d6] mb-2">Requisitos da senha:</p>
              <ul className="pl-4 space-y-1.5">
                {requisitos.map(([r, ok]) => <li key={r} className={newPassword && ok ? 'text-[#28C76F]' : ''}>{r}</li>)}
              </ul>
            </div>
            {passwordMsg && <p className={`text-[13px] ${passwordMsg.type === 'success' ? 'text-[#28C76F]' : 'text-[#EA5455]'}`}>{passwordMsg.text}</p>}
            <div className="flex flex-wrap gap-3">
              <button onClick={descartarSenha} className={`${btnContorno} min-w-[140px]`}>Descartar</button>
              <button onClick={() => void handlePasswordChange()} disabled={passwordSaving} className={`${btnPrimario} min-w-[140px]`}>{passwordSaving ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </Cartao>
        </div>

        <div className="space-y-6">
          <Cartao titulo="Autenticação de dois fatores (2FA)" acao={<LockOpen className="w-[22px] h-[22px] text-[#EA5455]" aria-hidden />}>
            <p>A autenticação de dois fatores está desativada. Este painel ainda não oferece 2FA.</p>
            <div className="flex justify-end"><button disabled title="Ainda não disponível" className={`${btnPrimario} min-w-[140px]`}>Ativar 2FA</button></div>
          </Cartao>
          <Cartao titulo="Configurações gerais das notificações">
            <p>Avisos de venda, sons e o que chega no celular ficam na tela de Notificações:</p>
            <Link href="/dashboard/notifications" className={`${btnPrimario} w-full`}>Abrir Notificações</Link>
          </Cartao>
          <Cartao titulo="Idioma da aplicação">
            <p>Selecione o idioma em que deseja visualizar a plataforma:</p>
            <select value="pt-BR" disabled aria-label="Idioma" className={campoFixo}><option value="pt-BR">Português (BR)</option></select>
          </Cartao>
        </div>
      </div>
    </div>
  );
}
