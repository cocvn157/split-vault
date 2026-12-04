import React, { useRef, useState } from 'react';
import {
  FileCode2,
  FileText,
  Layers,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  CHAIN_ID,
  DEMO_PERSONAS,
  SplitVaultRealm,
  createSeededRealm,
  shortAddr,
  shortDigest,
} from './engine/splitVaultRealm';
import { WaterfallWorkbench } from './components/WaterfallWorkbench';
import { RenderExplorer } from './components/RenderExplorer';
import { SafetyLab } from './components/SafetyLab';
import { CliSourcesHub } from './components/CliSourcesHub';

type SectionId = 'workbench' | 'render' | 'safety' | 'cli';

const NAV_ITEMS: { id: SectionId; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }[] = [
  { id: 'workbench', label: 'Waterfall ledger', icon: Layers },
  { id: 'render', label: 'gnoweb Render', icon: FileText },
  { id: 'safety', label: 'Safety proofs', icon: ShieldCheck },
  { id: 'cli', label: 'gnokey & Gno source', icon: FileCode2 },
];

export const App: React.FC = () => {
  const realmRef = useRef<SplitVaultRealm>(createSeededRealm());
  const [, setTick] = useState(0);
  const [section, setSection] = useState<SectionId>('workbench');
  const [selectedVaultId, setSelectedVaultId] = useState<number>(1);
  const [activeCaller, setActiveCaller] = useState<string>(DEMO_PERSONAS[0].address);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const realm = realmRef.current;
  const stats = realm.getStats();
  const activeVault = realm.getVault(selectedVaultId) ?? realm.listVaults()[0];

  const handleMutate = (message: string, isError = false) => {
    setNotice({ text: message, isError });
    setTick((t) => t + 1);
  };

  const handleReset = () => {
    realmRef.current = createSeededRealm();
    setSelectedVaultId(1);
    setActiveCaller(DEMO_PERSONAS[0].address);
    setNotice({ text: 'Reset local ledger to seeded onyx-1 treasury state.', isError: false });
    setTick((t) => t + 1);
  };

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="sidebar" aria-label="SplitVault navigation">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M2.5 4h11M2.5 8h7.5M2.5 12h4.5"
                stroke="#F8F7F4"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="2" fill="#E89A78" />
            </svg>
          </div>
          <div>
            <div className="brand-name">SplitVault</div>
            <div className="brand-sub">Gno.land treasury realm</div>
          </div>
        </div>

        <nav className="nav-section">
          <div className="nav-heading">Workspace</div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${section === item.id ? 'active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <Icon size={16} strokeWidth={1.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-card">
          <div className="nav-heading" style={{ padding: 0 }}>
            Active EOA signer
          </div>
          <select
            aria-label="Active EOA signer"
            className="select"
            style={{ height: 34, fontSize: 13 }}
            value={activeCaller}
            onChange={(e) => setActiveCaller(e.target.value)}
          >
            {DEMO_PERSONAS.map((p) => (
              <option key={p.address} value={p.address}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="sidebar-meta-row">
            <span className="sidebar-meta-label">Address</span>
            <span className="sidebar-meta-value mono">{shortAddr(activeCaller)}</span>
          </div>
          <div className="sidebar-meta-row">
            <span className="sidebar-meta-label">Wallet</span>
            <span className="sidebar-meta-value mono">
              {realm.getWalletBalance(activeCaller).toLocaleString('en-US')} ugnot
            </span>
          </div>
        </div>

        <div className="sidebar-card" style={{ marginTop: 'auto' }}>
          <div className="sidebar-meta-row">
            <span className="sidebar-meta-label">Chain</span>
            <span className="sidebar-meta-value mono">{CHAIN_ID}</span>
          </div>
          <div className="sidebar-meta-row">
            <span className="sidebar-meta-label">Height</span>
            <span className="sidebar-meta-value mono">#{stats.blockHeight}</span>
          </div>
          <div className="sidebar-meta-row">
            <span className="sidebar-meta-label">Invariant</span>
            <span
              className="sidebar-meta-value"
              style={{ color: stats.conserved ? '#1D5E48' : '#9A3412' }}
            >
              {stats.conserved ? '0 dust · conserved' : 'Mismatch'}
            </span>
          </div>
          <div className="sidebar-meta-row">
            <span className="sidebar-meta-label">Audit head</span>
            <span className="sidebar-meta-value mono">{shortDigest(stats.latestAuditDigest)}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <div className="mobile-nav">
        <div className="mobile-nav-row">
          <div className="brand-block" style={{ padding: 0 }}>
            <div className="brand-mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M2.5 4h11M2.5 8h7.5M2.5 12h4.5"
                  stroke="#F8F7F4"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <circle cx="12" cy="12" r="2" fill="#E89A78" />
              </svg>
            </div>
            <div>
              <div className="brand-name">SplitVault</div>
              <div className="brand-sub mono">
                {CHAIN_ID} · #{stats.blockHeight}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={handleReset}>
            <RotateCcw size={14} strokeWidth={1.5} />
            Reset
          </button>
        </div>

        <select
          aria-label="Mobile EOA signer"
          className="select"
          style={{ height: 34, fontSize: 13 }}
          value={activeCaller}
          onChange={(e) => setActiveCaller(e.target.value)}
        >
          {DEMO_PERSONAS.map((p) => (
            <option key={p.address} value={p.address}>
              {p.name} ({shortAddr(p.address)})
            </option>
          ))}
        </select>

        <div className="mobile-tabs">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`btn btn-sm ${section === item.id ? 'btn-primary' : ''}`}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="main-area">
        <header className="page-header">
          <div>
            <h1 className="page-title">Programmable 3-tier revenue waterfall</h1>
            <p className="page-subtitle">
              Priority recoupment, zero-dust 10,000 BPS royalty splits, and epoch DAO overflow on
              Gno.land v0.9
            </p>
          </div>
          <div className="header-controls">
            <span className="status-chip sage">
              <span className="dot" />
              Claimable + Withdrawn == Deposited
            </span>
            <button type="button" className="btn btn-sm" onClick={handleReset}>
              <RotateCcw size={14} strokeWidth={1.5} />
              Reset state
            </button>
          </div>
        </header>

        {/* Global Accounting KPI Row */}
        <section className="kpi-strip" aria-label="Treasury accounting totals">
          <div className="kpi-card">
            <span className="kpi-label">Total deposited</span>
            <span className="kpi-value">{stats.totalDepositedUgnot.toLocaleString('en-US')}</span>
            <span className="kpi-meta mono">
              ugnot across {stats.vaultCount} vaults · {stats.receiptCount} receipts
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Claimable pull balances</span>
            <span className="kpi-value accent">
              {stats.totalClaimableUgnot.toLocaleString('en-US')}
            </span>
            <span className="kpi-meta mono">
              Realm bank {realm.getRealmBalance().toLocaleString('en-US')} ugnot
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Withdrawn payouts</span>
            <span className="kpi-value">{stats.totalWithdrawnUgnot.toLocaleString('en-US')}</span>
            <span className="kpi-meta">CEI direct EOA pull transfers</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Zero-dust remainder routed</span>
            <span className="kpi-value" style={{ color: '#1D5E48' }}>
              {stats.totalDustAssignedUgnot.toLocaleString('en-US')}
            </span>
            <span className="kpi-meta mono">ugnot routed · 0 rounding loss</span>
          </div>
        </section>

        {notice && (
          <div
            role="status"
            className={`notice ${notice.isError ? 'error' : 'success'}`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {section === 'workbench' && (
          <WaterfallWorkbench
            realm={realm}
            selectedVaultId={selectedVaultId}
            onSelectVault={setSelectedVaultId}
            activeCaller={activeCaller}
            onMutate={handleMutate}
          />
        )}

        {section === 'render' && (
          <RenderExplorer realm={realm} selectedVaultId={selectedVaultId} />
        )}

        {section === 'safety' && <SafetyLab />}

        {section === 'cli' && activeVault && <CliSourcesHub vault={activeVault} />}
      </main>
    </div>
  );
};
