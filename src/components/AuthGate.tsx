import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  RotateCcw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { AuthSessionResponse } from '../types';
import { JusTriagemLogo } from './JusTriagemLogo';

export type InitialAuthScreenMode = 'login' | 'register-demo' | 'register-purchase';

interface AuthGateProps {
  initialMode?: InitialAuthScreenMode;
  onBackToLanding?: () => void;
  onAuthenticated: (session: AuthSessionResponse, intendedFlow?: 'demo' | 'purchase') => void;
}

type AuthScreenMode =
  | 'login'
  | 'totp'
  | 'forgot'
  | 'reset'
  | 'register'
  | 'register-totp'
  | 'admin-bootstrap';

export function AuthGate({
  initialMode = 'login',
  onBackToLanding,
  onAuthenticated,
}: AuthGateProps) {
  const [mode, setMode] = useState<AuthScreenMode>(
    initialMode === 'login' ? 'login' : 'register'
  );
  const [intendedFlow, setIntendedFlow] = useState<'demo' | 'purchase'>(
    initialMode === 'register-purchase' ? 'purchase' : 'demo'
  );

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Standard 2FA challenge (NO code ever shown)
  const [challengeId, setChallengeId] = useState('');
  const [challengeInfo, setChallengeInfo] = useState<{
    lawyerName: string;
    officeName: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Registration state (Free Demo / Buy Now)
  const [regOfficeName, setRegOfficeName] = useState('');
  const [regLawyerName, setRegLawyerName] = useState('');
  const [regOab, setRegOab] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDocument, setRegDocument] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [registrationId, setRegistrationId] = useState('');
  const [totpQrDataUrl, setTotpQrDataUrl] = useState<string>('');
  const [totpSetupSecret, setTotpSetupSecret] = useState<string>('');
  const [regTotpCode, setRegTotpCode] = useState('');

  // Password recovery state (no reset code exposed)
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetInfoMsg, setResetInfoMsg] = useState<string | null>(null);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

  // First-run Admin bootstrap claim (no hardcoded passwords)
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminQrDataUrl, setAdminQrDataUrl] = useState<string>('');
  const [adminTotpSecret, setAdminTotpSecret] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode === 'login' ? 'login' : 'register');
    setIntendedFlow(initialMode === 'register-purchase' ? 'purchase' : 'demo');
    setError(null);
  }, [initialMode]);

  useEffect(() => {
    fetch('/api/auth/admin-bootstrap-status')
      .then((r) => r.json())
      .then((d) => setNeedsAdminBootstrap(Boolean(d.needsBootstrap)))
      .catch(() => {});
  }, []);

  const renderQr = async (otpauthUri: string): Promise<string> => {
    try {
      return await QRCode.toDataURL(otpauthUri, { width: 180, margin: 1 });
    } catch {
      return '';
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'E-mail ou senha inválidos.');
        return;
      }
      setChallengeId(data.challengeId);
      setChallengeInfo({
        lawyerName: data.lawyerName,
        officeName: data.officeName,
      });
      setTotpCode('');
      setMode('totp');
    } catch {
      setError('Erro de conexão ao validar acesso.');
    } finally {
      setLoading(false);
    }
  };

  const handleDirectDemoEntry = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/demo-entry', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível abrir o ambiente de demonstração.');
        return;
      }
      onAuthenticated(data as AuthSessionResponse);
    } catch {
      setError('Erro de conexão ao iniciar demonstração.');
    } finally {
      setLoading(false);
    }
  };

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, code: totpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Código 2FA inválido.');
        return;
      }
      onAuthenticated(data as AuthSessionResponse);
    } catch {
      setError('Erro de conexão ao verificar código.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          officeName: regOfficeName,
          lawyerName: regLawyerName,
          oab: regOab,
          email: regEmail,
          ownerDocument: regDocument,
          password: regPassword,
          intendedFlow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível iniciar o cadastro.');
        return;
      }
      setRegistrationId(data.registrationId);
      setTotpSetupSecret(data.totpSecret);
      setTotpQrDataUrl(await renderQr(data.otpauthUri));
      setRegTotpCode('');
      setMode('register-totp');
    } catch {
      setError('Erro de conexão ao cadastrar escritório.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register-verify-totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationId, code: regTotpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Código do autenticador inválido.');
        return;
      }
      onAuthenticated(data as AuthSessionResponse, data.intendedFlow);
    } catch {
      setError('Erro de conexão ao confirmar 2FA.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível solicitar a recuperação.');
        return;
      }
      setResetInfoMsg(
        data.message ||
          'Se o e-mail estiver cadastrado, um código temporário foi enviado ao canal de recuperação.'
      );
      setMode('reset');
    } catch {
      setError('Erro de conexão ao solicitar recuperação.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail, code: resetCode, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível redefinir a senha.');
        return;
      }
      setResetSuccessMsg('Senha redefinida com sucesso. Entre com sua nova senha.');
      setPassword('');
      setEmail(resetEmail);
      setMode('login');
    } catch {
      setError('Erro de conexão ao redefinir senha.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/admin-bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminNewPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível configurar o acesso administrativo.');
        return;
      }
      setAdminTotpSecret(data.totpSecret);
      setAdminQrDataUrl(await renderQr(data.otpauthUri));
      setNeedsAdminBootstrap(false);
      setEmail('comercial@avatix.com.br');
    } catch {
      setError('Erro de conexão ao configurar administrador.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col justify-center px-4 py-8 sm:px-6">
      <div className="w-full max-w-md mx-auto">
        {onBackToLanding && (
          <button
            type="button"
            onClick={onBackToLanding}
            className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#162947]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar para a página inicial</span>
          </button>
        )}

        <div className="mb-6 text-center">
          <div className="inline-flex items-center justify-center mb-3">
            <JusTriagemLogo size={52} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#162947]">JusTriagem</h1>
          <p className="mt-1 text-sm text-slate-600">
            Triagem jurídica, revisão obrigatória, prazos e honorários via Pix.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 space-y-5">
          {mode === 'login' && (
            <>
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Entrar no escritório</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Acesso protegido com senha e aplicativo autenticador (2FA).
                  </p>
                </div>

                {resetSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                    {resetSuccessMsg}
                  </div>
                )}

                <div>
                  <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                    E-mail profissional
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome@escritorio.com.br"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                      Senha
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setResetSuccessMsg(null);
                        setResetEmail(email);
                        setMode('forgot');
                      }}
                      className="text-xs font-medium text-[#162947] hover:underline"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                      required
                    />
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] px-4 py-3 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>{loading ? 'Validando...' : 'Continuar'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setIntendedFlow('demo');
                    setMode('register');
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-[#162947] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Cadastrar escritório para testar grátis</span>
                </button>

                <button
                  type="button"
                  onClick={handleDirectDemoEntry}
                  disabled={loading}
                  className="w-full min-h-[42px] px-4 py-2 border border-slate-300 hover:border-[#162947] hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl transition-colors"
                >
                  Abrir demonstração rápida (dados fictícios)
                </button>

                {needsAdminBootstrap && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('admin-bootstrap');
                    }}
                    className="w-full text-center text-[11px] text-slate-500 hover:text-[#162947] pt-1 underline"
                  >
                    Primeiro acesso AVATIX? Configurar senha e 2FA do Admin
                  </button>
                )}
              </div>
            </>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterStart} className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {intendedFlow === 'purchase'
                    ? 'Cadastrar escritório e comprar (R$ 400)'
                    : 'Testar grátis — cadastrar escritório'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {intendedFlow === 'purchase'
                    ? 'Crie sua conta com 2FA e siga direto para o pagamento único no Asaas.'
                    : 'Inclui 1 atendimento completo gratuito. Se comprar depois, todos os dados são mantidos.'}
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do escritório *
                  </label>
                  <input
                    type="text"
                    value={regOfficeName}
                    onChange={(e) => setRegOfficeName(e.target.value)}
                    placeholder="Ex.: Advocacia Oliveira"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Seu nome *
                    </label>
                    <input
                      type="text"
                      value={regLawyerName}
                      onChange={(e) => setRegLawyerName(e.target.value)}
                      placeholder="Dra. / Dr. Nome"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      OAB (opcional)
                    </label>
                    <input
                      type="text"
                      value={regOab}
                      onChange={(e) => setRegOab(e.target.value)}
                      placeholder="OAB/UF 00000"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    E-mail profissional *
                  </label>
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="contato@escritorio.com.br"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                    required
                  />
                </div>

                {intendedFlow === 'purchase' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      CPF ou CNPJ (para emissão no Asaas)
                    </label>
                    <input
                      type="text"
                      value={regDocument}
                      onChange={(e) => setRegDocument(e.target.value)}
                      placeholder="Somente números ou formatado"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Senha de acesso (mínimo 6 caracteres) *
                  </label>
                  <input
                    type="password"
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Crie uma senha forte"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                    required
                  />
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Preparando 2FA...' : 'Avançar para configurar 2FA'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="text-center text-xs text-slate-500">
                Já tem conta?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className="font-semibold text-[#162947] hover:underline"
                >
                  Entrar no escritório
                </button>
              </div>
            </form>
          )}

          {mode === 'register-totp' && (
            <form onSubmit={handleRegisterVerifyTotp} className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Ativar autenticação em 2 etapas (TOTP)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Escaneie o QR Code no Google Authenticator, Authy ou aplicativo compatível e digite
                  o código de 6 dígitos gerado pelo aplicativo.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center gap-3 text-center">
                {totpQrDataUrl && (
                  <img
                    src={totpQrDataUrl}
                    alt="QR Code TOTP"
                    className="w-44 h-44 bg-white p-2 rounded-xl border border-slate-200"
                  />
                )}
                <div className="text-[11px] text-slate-600">
                  Chave manual (se preferir digitar no app):{' '}
                  <div className="mt-1 font-mono-tabular font-semibold text-slate-900 break-all">
                    {totpSetupSecret}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Código de 6 dígitos do aplicativo *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={regTotpCode}
                  onChange={(e) => setRegTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full min-h-[44px] px-4 py-2 text-base font-mono-tabular tracking-widest border border-slate-300 rounded-xl"
                  required
                />
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('register');
                  }}
                  className="w-1/3 min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-700"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={loading || regTotpCode.length !== 6}
                  className="w-2/3 min-h-[44px] px-4 py-2 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{loading ? 'Concluindo...' : 'Ativar conta e entrar'}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'totp' && challengeInfo && (
            <form onSubmit={handleTotpSubmit} className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Verificação em duas etapas</h2>
                <p className="mt-1 text-xs text-slate-600">
                  {challengeInfo.lawyerName} · {challengeInfo.officeName}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Digite o código de 6 dígitos exibido no seu aplicativo autenticador (TOTP).
              </div>

              <div>
                <label htmlFor="totp-code" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Código de 6 dígitos
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="totp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full min-h-[44px] pl-10 pr-4 py-2 text-base font-mono-tabular tracking-widest border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                    required
                  />
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="sm:w-1/3 min-h-[44px] px-4 py-2.5 border border-slate-300 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={loading || totpCode.length !== 6}
                  className="sm:w-2/3 min-h-[48px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2"
                >
                  <span>{loading ? 'Verificando...' : 'Confirmar e entrar'}</span>
                  <ShieldCheck className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Recuperar senha</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Informe o e-mail cadastrado no escritório para gerar o código de redefinição.
                </p>
              </div>

              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                  E-mail cadastrado
                </label>
                <input
                  id="reset-email"
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="nome@escritorio.com.br"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                  required
                />
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="w-1/3 min-h-[44px] px-4 py-2 border border-slate-300 rounded-xl text-sm font-medium text-slate-700"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-2/3 min-h-[44px] px-4 py-2 bg-[#162947] text-white rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{loading ? 'Enviando...' : 'Solicitar código'}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Definir nova senha</h2>
                <p className="mt-1 text-xs text-slate-600">
                  {resetInfoMsg || 'Informe o código recebido e escolha uma nova senha com no mínimo 6 caracteres.'}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Código de recuperação</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Nova senha</label>
                <input
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                  required
                />
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="w-1/3 min-h-[44px] px-4 py-2 border border-slate-300 rounded-xl text-sm font-medium text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-2/3 min-h-[44px] px-4 py-2 bg-[#162947] text-white rounded-xl text-sm font-semibold"
                >
                  {loading ? 'Salvando...' : 'Salvar nova senha'}
                </button>
              </div>
            </form>
          )}

          {mode === 'admin-bootstrap' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Configuração inicial do Admin (AVATIX)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Conta exclusiva: <strong>comercial@avatix.com.br</strong>
                </p>
              </div>

              {adminQrDataUrl ? (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center gap-2 text-center">
                    <img
                      src={adminQrDataUrl}
                      alt="QR Code TOTP Admin"
                      className="w-40 h-40 bg-white p-2 rounded-xl border border-slate-200"
                    />
                    <div className="text-[11px] text-slate-600">
                      Adicione no autenticador e clique abaixo para entrar:
                      <div className="font-mono-tabular font-semibold text-slate-900 mt-1 break-all">
                        {adminTotpSecret}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="w-full min-h-[44px] px-4 py-2 bg-[#162947] text-white rounded-xl text-sm font-semibold"
                  >
                    Ir para o login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleAdminBootstrap} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nova senha do administrador (mín. 8 caracteres)
                    </label>
                    <input
                      type="password"
                      minLength={8}
                      value={adminNewPassword}
                      onChange={(e) => setAdminNewPassword(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                      required
                    />
                  </div>
                  {error && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                      {error}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('login')}
                      className="w-1/3 min-h-[42px] border border-slate-300 rounded-xl text-xs font-medium text-slate-700"
                    >
                      Voltar
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-2/3 min-h-[42px] bg-[#162947] text-white rounded-xl text-xs font-semibold"
                    >
                      {loading ? 'Configurando...' : 'Definir senha e gerar QR 2FA'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-slate-500">
          Comunicação criptografada · Dados protegidos e isolados por escritório
        </p>
      </div>
    </div>
  );
}
