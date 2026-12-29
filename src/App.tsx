import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  AlertTriangle,
  ChevronRight,
  Mic,
  FileText,
  X,
} from 'lucide-react';
import type {
  AccessLogEntry,
  AuthSessionResponse,
  ConfirmedDeadline,
  FeeProposal,
  LawyerProfile,
  LegalCase,
  Office,
  OfficeUsageSummary,
  OrderType,
  PurchaseOrder,
} from './types';
import { LandingPage } from './components/LandingPage';
import { AuthGate, type InitialAuthScreenMode } from './components/AuthGate';
import { AdminDashboard } from './components/AdminDashboard';
import { UpgradeCheckoutModal } from './components/UpgradeCheckoutModal';
import { JusTriagemLogo } from './components/JusTriagemLogo';
import { NewIntakeFlow } from './components/NewIntakeFlow';
import { CaseDetailWorkspace } from './components/CaseDetailWorkspace';
import { DeadlinesView } from './components/DeadlinesView';
import { FeesView } from './components/FeesView';
import { PlanUsageView } from './components/PlanUsageView';
import { SecurityComplianceView } from './components/SecurityComplianceView';
import { LegalPageView, type LegalPageSlug } from './components/LegalPageView';
import { signOutFirebaseClient, testConnection } from './lib/firebaseClient';

function resolveLegalPageFromPath(pathname: string): LegalPageSlug | null {
  const clean = pathname.replace(/\/+$/, '').toLowerCase();
  if (clean === '/privacidade') return 'privacidade';
  if (clean === '/termos') return 'termos';
  return null;
}

type ActiveTab = 'triagem' | 'prazos' | 'honorarios' | 'plano' | 'seguranca';

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  attempts = 3
): Promise<Response> {
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status >= 500 && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (i + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (i + 1)));
      }
    }
  }
  throw lastError ?? new Error('Falha de rede');
}

export default function App() {
  const [legalPage, setLegalPage] = useState<LegalPageSlug | null>(() =>
    typeof window !== 'undefined' ? resolveLegalPageFromPath(window.location.pathname) : null
  );
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [unauthView, setUnauthView] = useState<'landing' | InitialAuthScreenMode>('landing');

  const navigateToPath = useCallback((path: string) => {
    if (window.location.pathname + window.location.hash !== path) {
      window.history.pushState({}, '', path);
    }
    const [pathnameOnly, hashPart] = path.split('#');
    const resolved = resolveLegalPageFromPath(pathnameOnly || '/');
    setLegalPage(resolved);
    if (!resolved) {
      setUnauthView('landing');
    }
    if (hashPart) {
      window.requestAnimationFrame(() => {
        document.getElementById(hashPart)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else {
      window.scrollTo({ top: 0 });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLegalPage(resolveLegalPageFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [activeTab, setActiveTab] = useState<ActiveTab>('triagem');
  const [showNewIntake, setShowNewIntake] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const [office, setOffice] = useState<Office | null>(null);
  const [user, setUser] = useState<LawyerProfile | null>(null);
  const [officeMembers, setOfficeMembers] = useState<LawyerProfile[]>([]);
  const [cases, setCases] = useState<LegalCase[]>([]);
  const [deadlines, setDeadlines] = useState<ConfirmedDeadline[]>([]);
  const [proposals, setProposals] = useState<FeeProposal[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLogEntry[]>([]);
  const [latestOrder, setLatestOrder] = useState<PurchaseOrder | null>(null);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [usage, setUsage] = useState<OfficeUsageSummary | null>(null);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'ok' | 'error'>('idle');
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);

  // Checkout Modal (R$ 400 license or add-on audio packs / quarterly expansion)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [checkoutOrderType, setCheckoutOrderType] = useState<OrderType>('license');
  const [upgradeReasonMessage, setUpgradeReasonMessage] = useState<string | undefined>(undefined);

  // Filters on Triagem list (cleared automatically on screen/tab transitions)
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'aguardando_revisao' | 'revisados'>('todos');

  const fetchWorkspace = useCallback(async (token: string) => {
    setLoadingWorkspace(true);
    try {
      const res = await fetchWithRetry(
        '/api/workspace',
        { headers: { Authorization: `Bearer ${token}` } },
        3
      );
      if (res.status === 401) {
        setSession(null);
        setUnauthView('login');
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setSyncState('error');
        setSyncErrorMessage(data.error || 'Não salvo — tente de novo.');
        return;
      }
      setOffice(data.office);
      setUser(data.user);
      setOfficeMembers(data.officeMembers ?? []);
      setCases(data.cases ?? []);
      setDeadlines(data.deadlines ?? []);
      setProposals(data.proposals ?? []);
      setAccessLogs(data.accessLogs ?? []);
      setLatestOrder(data.latestOrder ?? null);
      setOrders(data.orders ?? (data.latestOrder ? [data.latestOrder] : []));
      if (data.usage) setUsage(data.usage as OfficeUsageSummary);
      setSyncState('ok');
      setSyncErrorMessage(null);
      setLastSyncedTime(
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      );
    } catch {
      setSyncState('error');
      setSyncErrorMessage('Não salvo / falha temporária de conexão — tente de novo.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    if (session?.token && !session.isAdmin) {
      fetchWorkspace(session.token);
    }
  }, [session?.token, session?.isAdmin, fetchWorkspace]);

  const handleAuthenticated = (
    auth: AuthSessionResponse,
    intendedFlow?: 'demo' | 'purchase'
  ) => {
    setSession(auth);
    if (!auth.isAdmin && auth.office) {
      setOffice(auth.office);
      setUser(auth.user);
      setOfficeMembers(auth.officeMembers ?? []);
      if (intendedFlow === 'purchase' && auth.office.status !== 'ativo') {
        setCheckoutOrderType('license');
        setUpgradeReasonMessage(
          'Finalize o pagamento único de R$ 400,00 abaixo para liberar atendimentos ilimitados no seu escritório.'
        );
        setShowUpgradeModal(true);
      }
    }
  };

  const handleQuickSandboxDemo = async () => {
    try {
      const res = await fetch('/api/auth/demo-entry', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        handleAuthenticated(data as AuthSessionResponse);
      } else {
        setUnauthView('login');
      }
    } catch {
      setUnauthView('login');
    }
  };

  const handleLogout = async () => {
    if (session?.token) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      }).catch(() => {});
    }
    await signOutFirebaseClient();
    setSession(null);
    setOffice(null);
    setUser(null);
    setCases([]);
    setDeadlines([]);
    setProposals([]);
    setAccessLogs([]);
    setLatestOrder(null);
    setOrders([]);
    setUsage(null);
    setSelectedCaseId(null);
    setShowNewIntake(false);
    setShowUpgradeModal(false);
    setCheckoutOrderType('license');
    setSearchQuery('');
    setStatusFilter('todos');
    setActiveTab('triagem');
    setSyncState('idle');
    setUnauthView('landing');
  };

  const handleDemoReset = async () => {
    if (!session?.token) return;
    const res = await fetch('/api/demo/reset', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.token) {
        setSession((prev) => (prev ? { ...prev, token: data.token } : prev));
      }
      setOffice(data.office);
      setUser(data.user);
      setOfficeMembers(data.officeMembers ?? []);
      setCases(data.cases);
      setDeadlines(data.deadlines);
      setProposals(data.proposals);
      setAccessLogs(data.accessLogs);
      setSelectedCaseId(null);
      setSearchQuery('');
      setSyncState('ok');
      setLastSyncedTime(
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      );
    }
  };

  const handleOpenNewIntake = () => {
    if (
      office &&
      office.status === 'demo' &&
      office.demoCaseLimit > 0 &&
      cases.length >= office.demoCaseLimit
    ) {
      setCheckoutOrderType('license');
      setUpgradeReasonMessage(
        `Sua demonstração gratuita inclui ${office.demoCaseLimit} atendimento completo (já cadastrado abaixo). Libere a licença definitiva (R$ 400, pagamento único) mantendo seus dados salvos.`
      );
      setShowUpgradeModal(true);
      return;
    }
    setActiveTab('triagem');
    setSelectedCaseId(null);
    setSearchQuery('');
    setShowNewIntake(true);
  };

  // Public standalone legal pages — always accessible without login (direct URL & F5)
  if (legalPage) {
    return <LegalPageView page={legalPage} onNavigate={navigateToPath} />;
  }

  // Unauthenticated routes: Sales Landing Page or AuthGate
  if (!session) {
    if (unauthView === 'landing') {
      return (
        <LandingPage
          onStartFreeDemo={() => setUnauthView('register-demo')}
          onStartPurchase={() => setUnauthView('register-purchase')}
          onGoToLogin={() => setUnauthView('login')}
          onQuickSandboxDemo={handleQuickSandboxDemo}
          onNavigate={navigateToPath}
        />
      );
    }
    return (
      <AuthGate
        initialMode={unauthView}
        onBackToLanding={() => setUnauthView('landing')}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  // Exclusive SaaS Admin Panel (Elizandro / AVATIX) — NEVER accesses office narratives
  if (session.isAdmin) {
    return (
      <AdminDashboard
        token={session.token}
        adminUser={session.user}
        onLogout={handleLogout}
      />
    );
  }

  if (!office || !user) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Carregando escritório...</div>
      </div>
    );
  }

  const isDemoMode = office.status === 'demo';
  const selectedCase = selectedCaseId ? cases.find((c) => c.id === selectedCaseId) ?? null : null;

  const pendingReviewsCount = cases.filter((c) => !c.review.reviewed).length;
  const reviewedCasesCount = cases.filter((c) => c.review.reviewed).length;
  const urgentAlertsCount = deadlines.filter((dl) => {
    if (dl.completed) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [y, m, d] = dl.dueDate.split('-').map(Number);
    const diff = Math.round((new Date(y, (m || 1) - 1, d || 1).getTime() - today.getTime()) / 86_400_000);
    return diff <= 7;
  }).length;

  const filteredCases = cases.filter((c) => {
    if (statusFilter === 'aguardando_revisao' && c.review.reviewed) return false;
    if (statusFilter === 'revisados' && !c.review.reviewed) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      c.clientName.toLowerCase().includes(q) ||
      c.intakeSheet.area.toLowerCase().includes(q) ||
      c.intakeSheet.summary.toLowerCase().includes(q)
    );
  });

  const navigateTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setSelectedCaseId(null);
    setShowNewIntake(false);
    setSearchQuery('');
    fetchWorkspace(session.token);
  };

  const openCaseById = (caseId: string) => {
    setActiveTab('triagem');
    setShowNewIntake(false);
    setSearchQuery('');
    setSelectedCaseId(caseId);
  };

  const markSavedNow = () => {
    setSyncState('ok');
    setSyncErrorMessage(null);
    setLastSyncedTime(
      new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    );
  };

  const renderMainContent = () => {
    if (activeTab === 'triagem') {
      if (showNewIntake) {
        return (
          <NewIntakeFlow
            token={session.token}
            isDemoMode={isDemoMode}
            audioRemainingSeconds={usage?.audioTotalRemainingSeconds}
            onCancel={() => {
              setShowNewIntake(false);
              setSearchQuery('');
            }}
            onCreated={(newCase) => {
              setCases((prev) => [newCase, ...prev]);
              setShowNewIntake(false);
              setSearchQuery('');
              setSelectedCaseId(newCase.id);
              markSavedNow();
              fetchWorkspace(session.token);
            }}
            onDemoLimitReached={(msg) => {
              setShowNewIntake(false);
              setCheckoutOrderType('license');
              setUpgradeReasonMessage(msg);
              setShowUpgradeModal(true);
            }}
            onOpenPlan={() => {
              setShowNewIntake(false);
              setSelectedCaseId(null);
              setActiveTab('plano');
              fetchWorkspace(session.token);
            }}
            onUsageUpdated={(nextUsage) => setUsage(nextUsage)}
          />
        );
      }

      if (selectedCase) {
        return (
          <CaseDetailWorkspace
            token={session.token}
            office={office}
            currentUser={user}
            officeMembers={officeMembers}
            caseItem={selectedCase}
            caseDeadlines={deadlines.filter((d) => d.caseId === selectedCase.id)}
            caseProposals={proposals.filter((p) => p.caseId === selectedCase.id)}
            onBack={() => {
              setSelectedCaseId(null);
              setSearchQuery('');
              fetchWorkspace(session.token);
            }}
            onCaseUpdated={(updated) => {
              setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
              markSavedNow();
            }}
            onCaseDeleted={(deletedId) => {
              setCases((prev) => prev.filter((c) => c.id !== deletedId));
              setDeadlines((prev) => prev.filter((d) => d.caseId !== deletedId));
              setProposals((prev) => prev.filter((p) => p.caseId !== deletedId));
              setSelectedCaseId(null);
              setSearchQuery('');
              markSavedNow();
              fetchWorkspace(session.token);
            }}
            onDeadlineCreated={(dl) => {
              setDeadlines((prev) => [...prev, dl]);
              markSavedNow();
            }}
            onDeadlineUpdated={(dl) => {
              setDeadlines((prev) => prev.map((item) => (item.id === dl.id ? dl : item)));
              markSavedNow();
            }}
            onProposalCreated={(prop, updatedCase) => {
              setProposals((prev) => [prop, ...prev]);
              setCases((prev) => prev.map((c) => (c.id === updatedCase.id ? updatedCase : c)));
              markSavedNow();
            }}
            onProposalPaid={(prop, updatedCase) => {
              setProposals((prev) => prev.map((p) => (p.id === prop.id ? prop : p)));
              if (updatedCase) {
                setCases((prev) => prev.map((c) => (c.id === updatedCase.id ? updatedCase : c)));
              }
              markSavedNow();
            }}
          />
        );
      }

      return (
        <div className="space-y-5 pb-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Triagem e fichas de atendimento
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Transforme áudio ou texto em ficha editável com revisão obrigatória antes dos honorários.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenNewIntake}
              className="min-h-[48px] px-5 py-2.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Novo atendimento</span>
            </button>
          </div>

          {/* Search & Segmented Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente, área ou fato..."
                className="w-full min-h-[44px] pl-10 pr-10 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="inline-flex p-1 bg-slate-200/70 rounded-xl gap-1 self-start overflow-x-auto max-w-full">
              {(
                [
                  ['todos', `Todos (${cases.length})`],
                  ['aguardando_revisao', `Revisão pendente (${pendingReviewsCount})`],
                  ['revisados', `Revisados (${reviewedCasesCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    statusFilter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loadingWorkspace && cases.length === 0 ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-28 bg-white border border-slate-200 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : filteredCases.length === 0 ? (
            searchQuery.trim() ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
                <Search className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="text-sm font-semibold text-slate-800">
                  Nenhum caso encontrado para &ldquo;{searchQuery.trim()}&rdquo;
                </div>
                <p className="text-xs text-slate-500">
                  Verifique a grafia ou limpe a busca para visualizar os atendimentos do escritório.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="min-h-[42px] px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Limpar busca</span>
                </button>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
                <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="text-sm font-semibold text-slate-800">
                  Nenhum atendimento nesta fila
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Cadastre um cliente com consentimento LGPD e envie um áudio ou texto para gerar a ficha.
                </p>
                <button
                  type="button"
                  onClick={handleOpenNewIntake}
                  className="min-h-[44px] px-4 py-2 bg-[#162947] text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Iniciar novo atendimento</span>
                </button>
              </div>
            )
          ) : (
            <div className="space-y-3">
              {filteredCases.map((c) => {
                const pendingConfirmCount = c.intakeSheet.missingInfo.filter(
                  (m) => m.status === 'a_confirmar'
                ).length;

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCaseId(c.id);
                    }}
                    className="w-full text-left bg-white border border-slate-200 hover:border-[#162947]/50 rounded-2xl p-4 sm:p-5 transition-colors flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{c.intakeSheet.area}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          {c.inputMode === 'audio' ? (
                            <Mic className="w-3 h-3" />
                          ) : (
                            <FileText className="w-3 h-3" />
                          )}
                          <span>{c.inputMode === 'audio' ? 'Áudio' : 'Texto'}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">
                          {new Date(c.updatedAt).toLocaleDateString('pt-BR')}
                        </span>
                        {pendingConfirmCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium font-mono-tabular">
                              {pendingConfirmCount} a confirmar
                            </span>
                          </>
                        )}
                      </div>

                      <div className="text-base font-bold text-slate-900 truncate">
                        {c.clientName}
                      </div>

                      <p className="text-sm text-slate-600 line-clamp-2">{c.intakeSheet.summary}</p>

                      <div className="pt-1 flex items-center gap-2 text-xs font-semibold">
                        {c.review.reviewed ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {c.status === 'pago'
                                ? 'Revisado · Honorários pagos'
                                : c.status === 'proposta_enviada'
                                  ? 'Revisado · Proposta Pix enviada'
                                  : 'Revisado pelo advogado'}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-700">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Aguardando revisão obrigatória do advogado</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (activeTab === 'prazos') {
      return (
        <DeadlinesView
          token={session.token}
          currentUser={user}
          officeMembers={officeMembers}
          deadlines={deadlines}
          cases={cases}
          onOpenCase={openCaseById}
          onDeadlineCreated={(dl) => {
            setDeadlines((prev) => [...prev, dl]);
            markSavedNow();
          }}
          onDeadlineUpdated={(dl) => {
            setDeadlines((prev) => prev.map((d) => (d.id === dl.id ? dl : d)));
            markSavedNow();
          }}
        />
      );
    }

    if (activeTab === 'honorarios') {
      return (
        <FeesView
          token={session.token}
          office={office}
          proposals={proposals}
          cases={cases}
          onOpenCase={openCaseById}
          onProposalPaid={(prop, updatedCase) => {
            setProposals((prev) => prev.map((p) => (p.id === prop.id ? prop : p)));
            if (updatedCase) {
              setCases((prev) => prev.map((c) => (c.id === updatedCase.id ? updatedCase : c)));
            }
            markSavedNow();
          }}
        />
      );
    }

    if (activeTab === 'plano') {
      const effectiveUsage: OfficeUsageSummary = usage ?? {
        usagePeriod: new Date().toISOString().slice(0, 7),
        audioIncludedSeconds: (isDemoMode ? 10 : 30) * 60,
        audioBaseSeconds: (isDemoMode ? 10 : 30) * 60,
        audioMaintenanceBonusSeconds: 0,
        audioMonthlyUsedSeconds: 0,
        audioMonthlyRemainingSeconds: (isDemoMode ? 10 : 30) * 60,
        audioExtraBalanceSeconds: 0,
        audioTotalRemainingSeconds: (isDemoMode ? 10 : 30) * 60,
        backupsLimit: isDemoMode ? 1 : 2,
        backupsBaseLimit: isDemoMode ? 1 : 2,
        backupsMaintenanceBonus: 0,
        backupsUsed: 0,
        backupsRemaining: isDemoMode ? 1 : 2,
        maintenanceActive: false,
        maintenanceExpiresAt: null,
        isDemoMode,
      };
      return (
        <PlanUsageView
          token={session.token}
          office={office}
          usage={effectiveUsage}
          orders={orders}
          onOpenCheckout={(type, reason) => {
            setCheckoutOrderType(type);
            setUpgradeReasonMessage(reason);
            setShowUpgradeModal(true);
          }}
          onBackupCompleted={() => {
            markSavedNow();
            fetchWorkspace(session.token);
          }}
        />
      );
    }

    return (
      <SecurityComplianceView
        token={session.token}
        office={office}
        user={user}
        isDemoMode={isDemoMode}
        latestOrder={latestOrder}
        officeMembers={officeMembers}
        cases={cases}
        accessLogs={accessLogs}
        onTeamUpdated={(members) => {
          setOfficeMembers(members);
          markSavedNow();
        }}
        onOpenUpgrade={() => {
          setCheckoutOrderType('license');
          setUpgradeReasonMessage(undefined);
          setShowUpgradeModal(true);
        }}
        onDemoReset={handleDemoReset}
        onLogout={handleLogout}
      />
    );
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      id: 'triagem',
      label: 'Triagem e Fichas',
      mobileLabel: 'Triagem',
      icon: ClipboardList,
      badge: pendingReviewsCount,
    },
    {
      id: 'prazos',
      label: 'Prazos (7/3/1d)',
      mobileLabel: 'Prazos',
      icon: CalendarClock,
      badge: urgentAlertsCount,
    },
    {
      id: 'honorarios',
      label: 'Honorários & Pix',
      mobileLabel: 'Pix',
      icon: QrCode,
    },
    {
      id: 'plano',
      label: 'Plano & Pacotes',
      mobileLabel: 'Plano',
      icon: Package,
    },
    {
      id: 'seguranca',
      label: 'Equipe & Segurança',
      mobileLabel: 'Segurança',
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <JusTriagemLogo size={32} />
          <span className="text-lg font-bold tracking-tight text-[#162947]">JusTriagem</span>
        </div>

        <nav className="flex-1 p-4 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#162947] text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`text-xs font-mono-tabular ${
                      active ? 'text-white/90' : 'text-amber-700 font-semibold'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <div className="text-xs font-semibold text-slate-900 truncate">{office.name}</div>
          <div className="text-xs text-slate-500 truncate">
            {user.name} · {user.role}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Sair
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <span className="lg:hidden inline-flex items-center gap-2 whitespace-nowrap shrink-0">
              <JusTriagemLogo size={26} />
              <span className="text-base font-bold tracking-tight text-[#162947]">JusTriagem</span>
            </span>
            <span className="hidden lg:inline text-sm text-slate-600 truncate">
              {office.name}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Unambiguous sync indicator */}
            {syncState === 'ok' && lastSyncedTime && (
              <span className="hidden sm:inline text-xs text-emerald-700 font-mono-tabular">
                Salvo às {lastSyncedTime}
              </span>
            )}
            {syncState === 'error' && (
              <button
                type="button"
                onClick={() => fetchWorkspace(session.token)}
                className="text-xs font-semibold text-red-700 hover:underline inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Não salvo — tentar de novo</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleOpenNewIntake}
              className="min-h-[38px] px-3.5 py-1.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo atendimento</span>
            </button>
          </div>
        </header>

        {/* Non-destructive sync error banner (never blanks out already loaded screen) */}
        {syncState === 'error' && syncErrorMessage && (
          <div className="bg-red-50 border-b border-red-200 px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 text-xs text-red-800">
            <span>{syncErrorMessage}</span>
            <button
              type="button"
              onClick={() => fetchWorkspace(session.token)}
              className="px-3 py-1 bg-white border border-red-300 rounded-lg font-semibold hover:bg-red-100 whitespace-nowrap"
            >
              Tentar de novo
            </button>
          </div>
        )}

        {/* Visible Free Demo Banner with Upgrade CTA */}
        {isDemoMode && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
            <span className="font-medium">
              <strong>Demonstração gratuita</strong> — {cases.length} de {office.demoCaseLimit}{' '}
              atendimento(s) utilizado(s). Ao comprar a licença definitiva, seus dados permanecem salvos.
            </span>
            <button
              type="button"
              onClick={() => {
                setCheckoutOrderType('license');
                setUpgradeReasonMessage(undefined);
                setShowUpgradeModal(true);
              }}
              className="px-3 py-1.5 bg-[#162947] hover:bg-[#1E3A63] text-white font-semibold rounded-lg whitespace-nowrap self-start sm:self-auto"
            >
              Comprar licença — R$ 400
            </button>
          </div>
        )}

        {/* Scrollable Content Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 lg:pb-8 max-w-6xl w-full mx-auto">
          {renderMainContent()}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Navegação principal"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTab(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-[#162947] font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] leading-tight whitespace-nowrap">
                {item.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Asaas Checkout Modal (License R$ 400 / Audio Packs / Quarterly Expansion) */}
      {showUpgradeModal && (
        <UpgradeCheckoutModal
          token={session.token}
          office={office}
          orderType={checkoutOrderType}
          reasonMessage={upgradeReasonMessage}
          onClose={() => setShowUpgradeModal(false)}
          onUpgraded={(updatedOffice, paidOrder, updatedUsage) => {
            setOffice(updatedOffice);
            if (paidOrder) {
              setLatestOrder(paidOrder);
              setOrders((prev) => {
                const exists = prev.some((o) => o.id === paidOrder.id);
                return exists
                  ? prev.map((o) => (o.id === paidOrder.id ? paidOrder : o))
                  : [paidOrder, ...prev];
              });
            }
            if (updatedUsage) {
              setUsage(updatedUsage);
            }
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    isDemoMode: updatedOffice.status === 'demo',
                    office: updatedOffice,
                  }
                : prev
            );
            markSavedNow();
          }}
        />
      )}
    </div>
  );
}
