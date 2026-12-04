import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  DEMO_PERSONAS,
  SplitVaultRealm,
  WaterfallVault,
  activeTierLabel,
  formatBpsPercent,
  formatUgnot,
  safeMulDivInt64,
  shortAddr,
  shortDigest,
} from '../engine/splitVaultRealm';
import { WaterfallDiagram } from './WaterfallDiagram';

interface WaterfallWorkbenchProps {
  realm: SplitVaultRealm;
  selectedVaultId: number;
  onSelectVault: (id: number) => void;
  activeCaller: string;
  onMutate: (message: string, isError?: boolean) => void;
}

interface EditableRow {
  address: string;
  label: string;
  bps: string;
}

const DEFAULT_NEW_ROWS: EditableRow[] = [
  { address: DEMO_PERSONAS[2].address, label: 'Core Engineering', bps: '5000' },
  { address: DEMO_PERSONAS[3].address, label: 'Editorial & Docs', bps: '3000' },
  { address: DEMO_PERSONAS[4].address, label: 'Audit Reserve', bps: '2000' },
];

function previewDeposit(vault: WaterfallVault, gross: number) {
  if (!Number.isInteger(gross) || gross <= 0) {
    return { t1: 0, t2: 0, t3: 0, dust: 0 };
  }
  const recoupRemaining = Math.max(0, vault.recoupTargetUgnot - vault.recoupedUgnot);
  const t1 = Math.min(gross, recoupRemaining);
  const afterT1 = gross - t1;
  let t2 = afterT1;
  let t3 = 0;
  if (afterT1 > 0 && vault.currentEpoch.epochCapUgnot > 0) {
    const capRemaining = Math.max(
      0,
      vault.currentEpoch.epochCapUgnot - vault.currentEpoch.epochDistributedTier2,
    );
    if (afterT1 > capRemaining) {
      t2 = capRemaining;
      t3 = afterT1 - capRemaining;
    }
  }
  let dust = 0;
  if (t2 > 0) {
    let allocated = 0;
    for (const s of vault.currentEpoch.stakeholders) {
      allocated += safeMulDivInt64(t2, s.bps, 10000);
    }
    dust = t2 - allocated;
  }
  return { t1, t2, t3, dust };
}

export const WaterfallWorkbench: React.FC<WaterfallWorkbenchProps> = ({
  realm,
  selectedVaultId,
  onSelectVault,
  activeCaller,
  onMutate,
}) => {
  const vaults = realm.listVaults();
  const vault = realm.getVault(selectedVaultId) ?? vaults[0];

  const [actionTab, setActionTab] = useState<'deposit' | 'rotate' | 'create'>('deposit');

  // Deposit form state
  const [depositAmount, setDepositAmount] = useState('1000003');
  const [depositMemo, setDepositMemo] = useState('Prime zero-dust royalty settlement');

  // Rotate epoch form state
  const [rotateRows, setRotateRows] = useState<EditableRow[]>([
    { address: DEMO_PERSONAS[2].address, label: 'Core Protocol Dev', bps: '5000' },
    { address: DEMO_PERSONAS[3].address, label: 'Design & Docs Guild', bps: '3000' },
    { address: DEMO_PERSONAS[4].address, label: 'Security Audit Pool', bps: '2000' },
  ]);
  const [rotateResidualIdx, setRotateResidualIdx] = useState(0);
  const [rotateEpochCap, setRotateEpochCap] = useState('1500000');
  const [rotateDaoReserve, setRotateDaoReserve] = useState(DEMO_PERSONAS[5].address);

  // Create waterfall form state
  const [newTitle, setNewTitle] = useState('Independent Publisher Revenue Split');
  const [newRecoupPayee, setNewRecoupPayee] = useState(DEMO_PERSONAS[1].address);
  const [newRecoupTarget, setNewRecoupTarget] = useState('400000');
  const [newEpochCap, setNewEpochCap] = useState('1000000');
  const [newDaoReserve, setNewDaoReserve] = useState(DEMO_PERSONAS[5].address);
  const [newRows, setNewRows] = useState<EditableRow[]>(DEFAULT_NEW_ROWS);
  const [newResidualIdx, setNewResidualIdx] = useState(0);

  const parsedDeposit = Number(depositAmount);
  const depositPreview = useMemo(
    () => (vault ? previewDeposit(vault, parsedDeposit) : { t1: 0, t2: 0, t3: 0, dust: 0 }),
    [vault, parsedDeposit],
  );

  const rotateBpsTotal = rotateRows.reduce((acc, r) => acc + (Number(r.bps) || 0), 0);
  const newBpsTotal = newRows.reduce((acc, r) => acc + (Number(r.bps) || 0), 0);

  const personaNameByAddr = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of DEMO_PERSONAS) {
      map.set(p.address, p.name);
    }
    return map;
  }, []);

  if (!vault) {
    return null;
  }

  const tier = activeTierLabel(vault);
  const callerClaimable = realm.getClaimable(vault.id, activeCaller);
  const isAdmin = activeCaller === vault.admin;

  const handleDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const amount = Math.floor(Number(depositAmount));
      realm.advanceBlocks(1);
      const receipt = realm.depositRevenue(
        { caller: activeCaller, sentUgnot: amount },
        vault.id,
        depositMemo,
      );
      onMutate(
        `Deposited ${formatUgnot(amount)} into Vault #${vault.id} (T1 ${receipt.tier1RecoupUgnot.toLocaleString('en-US')}, T2 ${receipt.tier2RoyaltyUgnot.toLocaleString('en-US')}, T3 ${receipt.tier3OverflowUgnot.toLocaleString('en-US')}, residual dust ${receipt.residualDustUgnot} routed).`,
      );
    } catch (err) {
      onMutate(err instanceof Error ? err.message : 'Deposit failed', true);
    }
  };

  const handleRotate = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const spec = rotateRows
        .map((r) => `${r.address.trim()}:${r.label.trim()}:${r.bps.trim()}`)
        .join(',');
      realm.advanceBlocks(1);
      const ver = realm.rotateSplitConfig(
        { caller: activeCaller },
        vault.id,
        spec,
        rotateResidualIdx,
        Math.floor(Number(rotateEpochCap) || 0),
        rotateDaoReserve,
      );
      onMutate(
        `Rotated Vault #${vault.id} to Epoch v${ver}. Prior claimable balances remain untouched.`,
      );
    } catch (err) {
      onMutate(err instanceof Error ? err.message : 'Epoch rotation failed', true);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const spec = newRows
        .map((r) => `${r.address.trim()}:${r.label.trim()}:${r.bps.trim()}`)
        .join(',');
      realm.advanceBlocks(1);
      const id = realm.createWaterfall(
        { caller: activeCaller },
        newTitle,
        newRecoupPayee,
        Math.floor(Number(newRecoupTarget) || 0),
        spec,
        newResidualIdx,
        Math.floor(Number(newEpochCap) || 0),
        newDaoReserve,
      );
      onSelectVault(id);
      setActionTab('deposit');
      onMutate(`Created Vault #${id} (${newTitle}) on Epoch v1.`);
    } catch (err) {
      onMutate(err instanceof Error ? err.message : 'Vault creation failed', true);
    }
  };

  const handleWithdraw = (addr: string) => {
    try {
      realm.advanceBlocks(1);
      const paid = realm.withdrawShare({ caller: addr }, vault.id);
      onMutate(
        `Withdrew ${formatUgnot(paid)} to ${personaNameByAddr.get(addr) ?? shortAddr(addr)} via CEI pull settlement.`,
      );
    } catch (err) {
      onMutate(err instanceof Error ? err.message : 'Withdrawal failed', true);
    }
  };

  return (
    <div>
      {/* Vault Selector Bar */}
      <div className="vault-selector" role="tablist" aria-label="Configured revenue waterfalls">
        {vaults.map((item) => {
          const itemTier = activeTierLabel(item);
          const isSelected = item.id === vault.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`vault-pill ${isSelected ? 'active' : ''}`}
              onClick={() => onSelectVault(item.id)}
            >
              <span className="mono" style={{ fontWeight: 600, color: '#0F4C5C' }}>
                #{item.id}
              </span>
              <span style={{ fontWeight: 500, color: '#181A1F' }}>{item.title}</span>
              <span
                className={`status-chip ${
                  itemTier === 'TIER_1_RECOUP'
                    ? 'ochre'
                    : itemTier === 'TIER_3_OVERFLOW'
                      ? 'terracotta'
                      : 'teal'
                }`}
              >
                <span className="dot" />
                {itemTier === 'TIER_1_RECOUP'
                  ? 'Tier 1 recoup'
                  : itemTier === 'TIER_3_OVERFLOW'
                    ? 'Tier 3 overflow'
                    : `Epoch v${item.epochVersion}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Primary Visual Moment + Interactive Action Column */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        {/* Left: Live 3-Tier Waterfall Diagram & Active Schedule */}
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                Vault #{vault.id} — {vault.title}
              </h2>
              <p className="panel-subtitle">
                Admin <span className="mono">{shortAddr(vault.admin)}</span> · Created at block{' '}
                <span className="mono">#{vault.createdAtBlk}</span> · Epoch{' '}
                <span className="mono">v{vault.epochVersion}</span>
              </p>
            </div>
            <span
              className={`status-chip ${
                tier === 'TIER_1_RECOUP'
                  ? 'ochre'
                  : tier === 'TIER_3_OVERFLOW'
                    ? 'terracotta'
                    : 'teal'
              }`}
            >
              <span className="dot" />
              {tier}
            </span>
          </div>

          <WaterfallDiagram vault={vault} />

          <div style={{ marginTop: 16 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                marginBottom: 8,
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                Active Epoch v{vault.epochVersion} royalty weights
              </span>
              <span className="mono" style={{ fontSize: 12, color: '#4A5260' }}>
                Sum 10,000 / 10,000 BPS · 0 ugnot dust lost
              </span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Stakeholder</th>
                    <th>Address</th>
                    <th className="num">BPS</th>
                    <th className="num">Share</th>
                    <th>Remainder rule</th>
                  </tr>
                </thead>
                <tbody>
                  {vault.currentEpoch.stakeholders.map((st) => (
                    <tr key={st.address}>
                      <td style={{ fontWeight: 500 }}>{st.label}</td>
                      <td className="mono" style={{ color: '#4A5260' }}>
                        {shortAddr(st.address)}
                      </td>
                      <td className="num">{st.bps.toLocaleString('en-US')}</td>
                      <td className="num">{formatBpsPercent(st.bps)}</td>
                      <td>
                        {st.isResidualSink ? (
                          <span className="status-chip teal">Residual sink</span>
                        ) : (
                          <span style={{ color: '#6C7482', fontSize: 12 }}>Floor share</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Transaction Workbench (Deposit / Rotate / Create) */}
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="tab-bar" role="tablist" aria-label="Vault operations">
            <button
              type="button"
              role="tab"
              aria-selected={actionTab === 'deposit'}
              className={`tab-btn ${actionTab === 'deposit' ? 'active' : ''}`}
              onClick={() => setActionTab('deposit')}
            >
              Deposit
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={actionTab === 'rotate'}
              className={`tab-btn ${actionTab === 'rotate' ? 'active' : ''}`}
              onClick={() => setActionTab('rotate')}
            >
              Rotate epoch
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={actionTab === 'create'}
              className={`tab-btn ${actionTab === 'create' ? 'active' : ''}`}
              onClick={() => setActionTab('create')}
            >
              New waterfall
            </button>
          </div>

          {actionTab === 'deposit' && (
            <form onSubmit={handleDeposit}>
              <div className="field">
                <label className="field-label" htmlFor="deposit-ugnot">
                  <span>Attached revenue (ugnot)</span>
                  <span className="mono" style={{ color: '#6C7482' }}>
                    OriginSend()
                  </span>
                </label>
                <input
                  id="deposit-ugnot"
                  type="number"
                  min={1}
                  step={1}
                  className="input mono"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                />
              </div>

              <div className="preset-row">
                <button
                  type="button"
                  className="btn btn-sm btn-subtle mono"
                  onClick={() => {
                    setDepositAmount('1');
                    setDepositMemo('1-ugnot zero-dust probe');
                  }}
                >
                  1 ugnot dust probe
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-subtle mono"
                  onClick={() => {
                    setDepositAmount('1000003');
                    setDepositMemo('Prime 1,000,003 ugnot split');
                  }}
                >
                  1,000,003 prime
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-subtle mono"
                  onClick={() => {
                    setDepositAmount('350000');
                    setDepositMemo('Monthly subscription settlement');
                  }}
                >
                  350,000 ugnot
                </button>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="deposit-memo">
                  <span>Settlement memo</span>
                  <span className="mono" style={{ color: '#6C7482' }}>
                    SHA-256 receipt
                  </span>
                </label>
                <input
                  id="deposit-memo"
                  type="text"
                  maxLength={160}
                  className="input"
                  value={depositMemo}
                  onChange={(e) => setDepositMemo(e.target.value)}
                />
              </div>

              <div className="preview-strip" aria-label="Waterfall routing preview">
                <div className="preview-cell">
                  <span className="preview-label">Tier 1 recoup</span>
                  <span className="preview-val">
                    {depositPreview.t1.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="preview-cell">
                  <span className="preview-label">Tier 2 split</span>
                  <span className="preview-val" style={{ color: '#0F4C5C' }}>
                    {depositPreview.t2.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="preview-cell">
                  <span className="preview-label">Tier 3 DAO</span>
                  <span className="preview-val" style={{ color: '#9A3412' }}>
                    {depositPreview.t3.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="preview-cell">
                  <span className="preview-label">Dust to sink</span>
                  <span className="preview-val" style={{ color: '#1D5E48' }}>
                    +{depositPreview.dust} ugnot
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  <ArrowDownToLine size={16} strokeWidth={1.5} />
                  Deposit revenue
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={callerClaimable <= 0}
                  onClick={() => handleWithdraw(activeCaller)}
                >
                  <ArrowUpRight size={16} strokeWidth={1.5} />
                  Withdraw ({callerClaimable.toLocaleString('en-US')})
                </button>
              </div>
            </form>
          )}

          {actionTab === 'rotate' && (
            <form onSubmit={handleRotate}>
              <p className="panel-subtitle" style={{ marginBottom: 12 }}>
                Rotating weights increments Epoch v{vault.epochVersion} to v{vault.epochVersion + 1}{' '}
                for future deposits only. Accrued claimable balances are never altered.
              </p>

              {!isAdmin && (
                <div className="notice error" style={{ marginBottom: 12 }}>
                  <span>
                    Active signer is not vault admin ({shortAddr(vault.admin)}). Submitting will
                    trigger the on-chain admin guard.
                  </span>
                </div>
              )}

              {rotateRows.map((row, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) 88px 34px',
                    gap: 8,
                    marginBottom: 8,
                    alignItems: 'center',
                  }}
                >
                  <input
                    aria-label={`Epoch stakeholder ${idx + 1} label`}
                    className="input"
                    value={row.label}
                    onChange={(e) =>
                      setRotateRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                      )
                    }
                  />
                  <input
                    aria-label={`Epoch stakeholder ${idx + 1} BPS`}
                    type="number"
                    min={1}
                    max={10000}
                    className="input mono"
                    value={row.bps}
                    onChange={(e) =>
                      setRotateRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, bps: e.target.value } : r)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={`Remove stakeholder ${idx + 1}`}
                    disabled={rotateRows.length <= 1}
                    onClick={() => {
                      setRotateRows((prev) => prev.filter((_, i) => i !== idx));
                      setRotateResidualIdx(0);
                    }}
                  >
                    <Trash2 size={14} strokeWidth={1.5} />
                  </button>
                </div>
              ))}

              <div className="form-row-2" style={{ marginTop: 8 }}>
                <div className="field">
                  <label className="field-label" htmlFor="rotate-residual">
                    <span>Residual dust sink</span>
                  </label>
                  <select
                    id="rotate-residual"
                    className="select"
                    value={rotateResidualIdx}
                    onChange={(e) => setRotateResidualIdx(Number(e.target.value))}
                  >
                    {rotateRows.map((r, idx) => (
                      <option key={idx} value={idx}>
                        #{idx} {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="rotate-cap">
                    <span>Epoch Tier 2 cap</span>
                  </label>
                  <input
                    id="rotate-cap"
                    type="number"
                    min={0}
                    className="input mono"
                    value={rotateEpochCap}
                    onChange={(e) => setRotateEpochCap(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="rotate-dao">
                  <span>DAO reserve address</span>
                </label>
                <input
                  id="rotate-dao"
                  className="input mono"
                  value={rotateDaoReserve}
                  onChange={(e) => setRotateDaoReserve(e.target.value)}
                />
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 12,
                  fontSize: 12,
                }}
              >
                <span style={{ color: '#4A5260' }}>Total weight check</span>
                <span
                  className="mono"
                  style={{
                    fontWeight: 600,
                    color: rotateBpsTotal === 10000 ? '#1D5E48' : '#9A3412',
                  }}
                >
                  {rotateBpsTotal.toLocaleString('en-US')} / 10,000 BPS
                </span>
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                <RefreshCw size={16} strokeWidth={1.5} />
                Rotate to Epoch v{vault.epochVersion + 1}
              </button>
            </form>
          )}

          {actionTab === 'create' && (
            <form onSubmit={handleCreate}>
              <div className="field">
                <label className="field-label" htmlFor="new-vault-title">
                  <span>Waterfall title</span>
                </label>
                <input
                  id="new-vault-title"
                  className="input"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </div>

              <div className="form-row-2">
                <div className="field">
                  <label className="field-label" htmlFor="new-recoup-target">
                    <span>Tier 1 recoup target</span>
                  </label>
                  <input
                    id="new-recoup-target"
                    type="number"
                    min={0}
                    className="input mono"
                    value={newRecoupTarget}
                    onChange={(e) => setNewRecoupTarget(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="new-epoch-cap">
                    <span>Tier 2 epoch cap</span>
                  </label>
                  <input
                    id="new-epoch-cap"
                    type="number"
                    min={0}
                    className="input mono"
                    value={newEpochCap}
                    onChange={(e) => setNewEpochCap(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-row-2">
                <div className="field">
                  <label className="field-label" htmlFor="new-recoup-payee">
                    <span>Recoupment payee</span>
                  </label>
                  <input
                    id="new-recoup-payee"
                    className="input mono"
                    value={newRecoupPayee}
                    onChange={(e) => setNewRecoupPayee(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="new-dao-reserve">
                    <span>Tier 3 DAO reserve</span>
                  </label>
                  <input
                    id="new-dao-reserve"
                    className="input mono"
                    value={newDaoReserve}
                    onChange={(e) => setNewDaoReserve(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <div className="field-label">
                  <span>Stakeholders (1 to 12, sum = 10,000 BPS)</span>
                  <span
                    className="mono"
                    style={{ color: newBpsTotal === 10000 ? '#1D5E48' : '#9A3412' }}
                  >
                    {newBpsTotal} / 10000
                  </span>
                </div>
                {newRows.map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) 82px',
                      gap: 8,
                    }}
                  >
                    <input
                      aria-label={`New vault stakeholder ${idx + 1} label`}
                      className="input"
                      value={row.label}
                      onChange={(e) =>
                        setNewRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                        )
                      }
                    />
                    <input
                      aria-label={`New vault stakeholder ${idx + 1} BPS`}
                      type="number"
                      min={1}
                      max={10000}
                      className="input mono"
                      value={row.bps}
                      onChange={(e) =>
                        setNewRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, bps: e.target.value } : r)),
                        )
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="new-residual">
                  <span>Deterministic residual sink</span>
                </label>
                <select
                  id="new-residual"
                  className="select"
                  value={newResidualIdx}
                  onChange={(e) => setNewResidualIdx(Number(e.target.value))}
                >
                  {newRows.map((r, idx) => (
                    <option key={idx} value={idx}>
                      #{idx} {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                <Plus size={16} strokeWidth={1.5} />
                Create waterfall vault
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Participant Pull Ledger & Conservation Proof */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Participant pull ledger</h2>
            <p className="panel-subtitle">
              Checks-Effects-Interactions pull settlement; each recipient withdraws independently
            </p>
          </div>
          <span className="status-chip sage">
            <span className="dot" />
            Conserved: {vault.totalClaimableUgnot.toLocaleString('en-US')} +{' '}
            {vault.totalWithdrawnUgnot.toLocaleString('en-US')} =={' '}
            {vault.totalDepositedUgnot.toLocaleString('en-US')} ugnot
          </span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Participant</th>
                <th>Address</th>
                <th className="num">Claimable</th>
                <th className="num">Withdrawn</th>
                <th className="num">Lifetime accrued</th>
                <th style={{ textAlign: 'right' }}>Pull action</th>
              </tr>
            </thead>
            <tbody>
              {vault.participantAddrs.map((addr) => {
                const cl = realm.getClaimable(vault.id, addr);
                const wd = realm.getWithdrawn(vault.id, addr);
                const roleName = personaNameByAddr.get(addr) ?? 'External account';
                return (
                  <tr key={addr}>
                    <td style={{ fontWeight: 500 }}>{roleName}</td>
                    <td className="mono" style={{ color: '#4A5260' }}>
                      {shortAddr(addr)}
                    </td>
                    <td className="num" style={{ color: cl > 0 ? '#0F4C5C' : '#6C7482' }}>
                      {cl.toLocaleString('en-US')}
                    </td>
                    <td className="num">{wd.toLocaleString('en-US')}</td>
                    <td className="num">{(cl + wd).toLocaleString('en-US')}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={cl <= 0}
                        onClick={() => handleWithdraw(addr)}
                      >
                        Withdraw
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Vault #{vault.id} conservation totals (ugnot)</td>
                <td className="num">{vault.totalClaimableUgnot.toLocaleString('en-US')}</td>
                <td className="num">{vault.totalWithdrawnUgnot.toLocaleString('en-US')}</td>
                <td className="num">{vault.totalDepositedUgnot.toLocaleString('en-US')}</td>
                <td className="num" style={{ color: '#1D5E48' }}>
                  0 dust lost
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Hash-Chained Distribution Receipts */}
      <div className="panel" style={{ marginBottom: 0 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">SHA-256 hash-chained distribution receipts</h2>
            <p className="panel-subtitle">
              Chain head <span className="mono">{shortDigest(vault.latestReceiptDigest)}</span> ·{' '}
              {vault.receipts.length} atomic settlements
            </p>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Epoch</th>
                <th>Block</th>
                <th className="num">Gross</th>
                <th className="num">Tier 1</th>
                <th className="num">Tier 2</th>
                <th className="num">Tier 3</th>
                <th className="num">Dust</th>
                <th>Memo</th>
                <th>Digest</th>
              </tr>
            </thead>
            <tbody>
              {[...vault.receipts].reverse().map((r) => (
                <tr key={r.seq}>
                  <td className="mono">#{r.seq}</td>
                  <td className="mono">v{r.epochVersion}</td>
                  <td className="mono">#{r.height}</td>
                  <td className="num">{r.grossUgnot.toLocaleString('en-US')}</td>
                  <td className="num">{r.tier1RecoupUgnot.toLocaleString('en-US')}</td>
                  <td className="num" style={{ color: '#0F4C5C' }}>
                    {r.tier2RoyaltyUgnot.toLocaleString('en-US')}
                  </td>
                  <td className="num" style={{ color: r.tier3OverflowUgnot > 0 ? '#9A3412' : '#6C7482' }}>
                    {r.tier3OverflowUgnot.toLocaleString('en-US')}
                  </td>
                  <td className="num" style={{ color: r.residualDustUgnot > 0 ? '#1D5E48' : '#6C7482' }}>
                    +{r.residualDustUgnot}
                  </td>
                  <td>{r.memo || '-'}</td>
                  <td className="mono" style={{ color: '#4A5260' }}>
                    {shortDigest(r.digest)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
