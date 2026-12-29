import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Lock,
  Mail,
  RotateCcw,
  UserPlus,
} from 'lucide-react';
import type { AuthSessionResponse } from '../types';
import { signInWithGooglePopup } from '../lib/firebaseClient';
import { JusTriagemLogo } from './JusTriagemLogo';

export type InitialAuthScreenMode = 'login' | 'register-demo' | 'register-purchase';

interface AuthGateProps {
  initialMode?: InitialAuthScreenMode;
  onBackToLanding?: () => void;
  onAuthenticated: (session: AuthSessionResponse, intendedFlow?: 'demo' | 'purchase') => void;
}

type AuthScreenMode = 'login' | 'forgot' | 'reset' | 'register';

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.225 1.18-3.24 0-5.99-2.19-6.97-5.14H1.015v3.14C3.035 21.18 7.195 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.03A7.2 7.2 0 0 1 4.65 12c0-.71.13-1.4.38-2.03V6.83H1.015A11.97 11.97 0 0 0 0 12c0 1.94.465 3.77 1.015 5.17l4.015-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.83c1.8 0 3.41.62 4.685 1.83l3.51-3.51C18.075 1.19 15.3 0 12 0 7.195 0 3.035 2.82 1.015 6.83l4.015 3.14c.98-2.95 3.73-5.14 6.97-5.14Z"
      />
    </svg>
  );
}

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

  // Secondary email/password login
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Secondary email/password registration
  const [regOfficeName, setRegOfficeName] = useState('');
  const [regLawyerName, setRegLawyerName] = useState('');
  const [regOab, setRegOab] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDocument, setRegDocument] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Password recovery state
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetInfoMsg, setResetInfoMsg] = useState<string | null>(null);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode === 'login' ? 'login' : 'register');
    setIntendedFlow(initialMode === 'register-purchase' ? 'purchase' : 'demo');
    setError(null);
  }, [initialMode]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const { idToken } = await signInWithGooglePopup();
      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, intendedFlow }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível entrar com Google.');
        return;
      }
      onAuthenticated(data as AuthSessionResponse, data.intendedFlow);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Login com Google cancelado.');
      } else if (code === 'auth/popup-blocked') {
        setError('A janela de login do Google foi bloqueada pelo navegador. Libere pop-ups e tente novamente.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          'Este domínio ainda não está autorizado no Firebase Authentication. Adicione o domínio em Authentication > Settings > Authorized domains.'
        );
      } else {
        setError('Erro ao autenticar com Google. Tente novamente.');
      }
    } finally {
      setGoogleLoading(false);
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
      onAuthenticated(data as AuthSessionResponse);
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
      const res = await fetch('/api/auth/demo-entry', { method: 'POST' });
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

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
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
        setError(data.error || 'Não foi possível concluir o cadastro.');
        return;
      }
      onAuthenticated(data as AuthSessionResponse, data.intendedFlow);
    } catch {
      setError('Erro de conexão ao cadastrar escritório.');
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
          'Se o e-mail estiver cadastrado com senha, um código temporário foi enviado ao canal de recuperação.'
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

  const googlePrimaryButton = (
    <button
      type="button"
      onClick={handleGoogleSignIn}
      disabled={googleLoading || loading}
      className="w-full min-h-[48px] px-4 py-3 bg-white hover:bg-slate-50 border-2 border-[#162947]/20 hover:border-[#162947] disabled:opacity-60 text-slate-900 text-sm font-semibold rounded-xl flex items-center justify-center gap-2.5 transition-colors"
    >
      <GoogleIcon />
      <span>{googleLoading ? 'Conectando ao Google...' : 'Entrar com Google'}</span>
    </button>
  );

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
              <div className="space-y-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Entrar no JusTriagem</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Acesso rápido e seguro para escritórios e administração (sem código adicional).
                  </p>
                </div>

                {resetSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                    {resetSuccessMsg}
                  </div>
                )}

                {googlePrimaryButton}
                <p className="text-[11px] text-slate-500 text-center">
                  Conta nova cria demonstração gratuita (1 atendimento). Quem já comprou entra com os dados salvos.
                </p>
              </div>

              <div className="relative flex items-center gap-3">
                <div className="flex-1 border-t border-slate-200" />
                <span className="text-[11px] font-medium text-slate-400">ou e-mail e senha</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-4">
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
                  disabled={loading || googleLoading}
                  className="w-full min-h-[46px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>{loading ? 'Entrando...' : 'Entrar com e-mail'}</span>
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
                  <span>Cadastrar escritório com e-mail</span>
                </button>

                <button
                  type="button"
                  onClick={handleDirectDemoEntry}
                  disabled={loading || googleLoading}
                  className="w-full min-h-[42px] px-4 py-2 border border-slate-300 hover:border-[#162947] hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl transition-colors"
                >
                  Abrir demonstração rápida (dados fictícios)
                </button>
              </div>
            </>
          )}

          {mode === 'register' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {intendedFlow === 'purchase'
                    ? 'Criar conta e comprar licença (R$ 400)'
                    : 'Testar grátis — criar conta do escritório'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {intendedFlow === 'purchase'
                    ? 'Entre com Google ou crie seu acesso para seguir direto ao pagamento único no Asaas.'
                    : 'Inclui 1 atendimento completo gratuito. Ao comprar depois, todos os dados são mantidos.'}
                </p>
              </div>

              {googlePrimaryButton}

              <div className="relative flex items-center gap-3">
                <div className="flex-1 border-t border-slate-200" />
                <span className="text-[11px] font-medium text-slate-400">ou cadastrar com e-mail</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-3">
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

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full min-h-[48px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2"
                >
                  <span>
                    {loading
                      ? 'Criando escritório...'
                      : intendedFlow === 'purchase'
                        ? 'Criar conta e seguir para pagamento'
                        : 'Criar conta gratuita e entrar'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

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
            </div>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Recuperar senha</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Informe o e-mail cadastrado com senha para gerar o código de redefinição.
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
        </div>

        <p className="mt-5 text-center text-xs text-slate-500">
          Dados armazenados com criptografia em trânsito e em repouso · Isolamento por escritório
        </p>
      </div>
    </div>
  );
}
