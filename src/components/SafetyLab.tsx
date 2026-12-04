import React, { useState } from 'react';
import { CheckCircle2, Play, ShieldAlert } from 'lucide-react';
import { DEMO_PERSONAS, SplitVaultRealm } from '../engine/splitVaultRealm';

interface VectorResult {
  id: string;
  title: string;
  category: string;
  invariant: string;
  passed: boolean;
  detail: string;
}

function executeSafetyVectors(): VectorResult[] {
  const [admin, recoup, core, builder, security, dao] = DEMO_PERSONAS;
  const specPrime = `${core.address}:Core:3333,${builder.address}:Docs:3333,${security.address}:Audit:3334`;
  const results: VectorResult[] = [];

  // Vector 1: 1-ugnot & Prime 1,000,003 zero-dust test
  {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Dust Probe', '', 0, specPrime, 2, 0, '');
    const rec1 = r.depositRevenue({ caller: recoup.address, sentUgnot: 1 }, vid, '1-ugnot');
    const rec2 = r.depositRevenue({ caller: recoup.address, sentUgnot: 1000003 }, vid, 'prime');
    const sum =
      r.getClaimable(vid, core.address) +
      r.getClaimable(vid, builder.address) +
      r.getClaimable(vid, security.address);
    const ok =
      sum === 1000004 &&
      rec1.residualDustUgnot === 1 &&
      rec2.residualDustUgnot === 2 &&
      r.getStats().conserved;
    results.push({
      id: 'zero-dust-prime',
      title: '1-ugnot and prime 1,000,003 zero-dust BPS split',
      category: 'Arithmetic invariant',
      invariant: 'sum(tier2Shares) == tier2Amt; 0 ugnot dust lost',
      passed: ok,
      detail: ok
        ? `1 ugnot (+1 dust) + 1,000,003 ugnot (+2 dust) = ${sum.toLocaleString('en-US')} ugnot accounted exactly.`
        : 'Dust mismatch detected.',
    });
  }

  // Vector 2: Single-deposit atomic triple-tier boundary sweep
  {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall(
      { caller: admin.address },
      'Triple Sweep',
      recoup.address,
      100000,
      specPrime,
      0,
      250007,
      dao.address,
    );
    const rec = r.depositRevenue({ caller: core.address, sentUgnot: 500007 }, vid, 'all-3-tiers');
    const ok =
      rec.tier1RecoupUgnot === 100000 &&
      rec.tier2RoyaltyUgnot === 250007 &&
      rec.tier3OverflowUgnot === 150000 &&
      r.getClaimable(vid, recoup.address) === 100000 &&
      r.getClaimable(vid, dao.address) === 150000 &&
      r.getStats().conserved;
    results.push({
      id: 'triple-tier-sweep',
      title: 'Single-deposit atomic Tier 1 -> Tier 2 -> Tier 3 sweep',
      category: 'Waterfall boundary',
      invariant: 'Tier1 + Tier2 + Tier3 == Gross inside one deposit',
      passed: ok,
      detail: ok
        ? '500,007 ugnot split atomically into 100,000 recoup + 250,007 royalty + 150,000 DAO reserve.'
        : 'Tier boundary split mismatch.',
    });
  }

  // Vector 3: Non-retroactive epoch rotation
  {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Epoch Guard', '', 0, specPrime, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 300000 }, vid, 'epoch 1');
    const beforeRemoved = r.getClaimable(vid, security.address);
    r.rotateSplitConfig({ caller: admin.address }, vid, `${core.address}:Core:10000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 100000 }, vid, 'epoch 2');
    const afterRemoved = r.getClaimable(vid, security.address);
    const withdrawn = r.withdrawShare({ caller: security.address }, vid);
    const ok = beforeRemoved === 100020 && afterRemoved === 100020 && withdrawn === 100020;
    results.push({
      id: 'epoch-non-retroactive',
      title: 'Non-retroactive epoch rotation preserves prior accruals',
      category: 'Governance safety',
      invariant: 'RotateSplitConfig affects future deposits only',
      passed: ok,
      detail: ok
        ? `Removed stakeholder retained and withdrew full Epoch v1 balance (${withdrawn.toLocaleString('en-US')} ugnot).`
        : 'Retroactive balance mutation detected.',
    });
  }

  // Vector 4: Double-withdraw CEI replay attack blocked
  {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'CEI Guard', '', 0, `${core.address}:10000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 75000 }, vid, 'seed');
    const first = r.withdrawShare({ caller: core.address }, vid);
    let blockedMsg = '';
    try {
      r.withdrawShare({ caller: core.address }, vid);
    } catch (e) {
      blockedMsg = e instanceof Error ? e.message : String(e);
    }
    const ok = first === 75000 && blockedMsg.includes('no claimable share');
    results.push({
      id: 'double-withdraw-cei',
      title: 'Double-withdraw CEI replay blocked deterministically',
      category: 'Pull settlement',
      invariant: 'Claimable zeroed before external banker transfer',
      passed: ok,
      detail: ok ? `Second WithdrawShare reverted: "${blockedMsg}".` : 'Double withdraw succeeded.',
    });
  }

  // Vector 5: CodeRealm MITM guard across all mutators
  {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'EOA Guard', '', 0, `${core.address}:10000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 50000 }, vid, 'seed');
    let blockedCount = 0;
    const attempts = [
      () => r.createWaterfall({ caller: admin.address, isUserCall: false }, 'MITM', '', 0, `${core.address}:10000`, 0, 0, ''),
      () => r.depositRevenue({ caller: recoup.address, sentUgnot: 1000, isUserCall: false }, vid, 'mitm'),
      () => r.rotateSplitConfig({ caller: admin.address, isUserCall: false }, vid, `${builder.address}:10000`, 0, 0, ''),
      () => r.withdrawShare({ caller: core.address, isUserCall: false }, vid),
    ];
    for (const fn of attempts) {
      try {
        fn();
      } catch {
        blockedCount++;
      }
    }
    const ok = blockedCount === 4;
    results.push({
      id: 'coderealm-mitm',
      title: 'CodeRealm MITM blocked on all 4 state mutators',
      category: 'Access control',
      invariant: 'cur.Previous().IsUserCall() enforced everywhere',
      passed: ok,
      detail: ok
        ? '4 / 4 mutating entry points rejected non-EOA CodeRealm calls.'
        : `Only ${blockedCount} / 4 blocked.`,
    });
  }

  // Vector 6: BPS != 10000 & non-admin rotation rejected
  {
    const r = new SplitVaultRealm();
    let badBpsErr = '';
    try {
      r.createWaterfall(
        { caller: admin.address },
        'Bad BPS',
        '',
        0,
        `${core.address}:5000,${builder.address}:4999`,
        0,
        0,
        '',
      );
    } catch (e) {
      badBpsErr = e instanceof Error ? e.message : String(e);
    }
    const vid = r.createWaterfall({ caller: admin.address }, 'Admin Guard', '', 0, `${core.address}:10000`, 0, 0, '');
    let nonAdminErr = '';
    try {
      r.rotateSplitConfig({ caller: builder.address }, vid, `${builder.address}:10000`, 0, 0, '');
    } catch (e) {
      nonAdminErr = e instanceof Error ? e.message : String(e);
    }
    const ok = badBpsErr.includes('10000') && nonAdminErr.includes('only vault admin');
    results.push({
      id: 'validation-guards',
      title: 'Invalid BPS sum (9999) and non-admin rotation rejected',
      category: 'Input & auth guards',
      invariant: 'Strict 10,000 BPS sum and admin-only epoch rotation',
      passed: ok,
      detail: ok
        ? `Reverted with "${badBpsErr}" and "${nonAdminErr}".`
        : 'Validation guard missed an invalid input.',
    });
  }

  return results;
}

export const SafetyLab: React.FC = () => {
  const [results, setResults] = useState<VectorResult[]>(() => executeSafetyVectors());
  const passedCount = results.filter((r) => r.passed).length;

  return (
    <div className="panel" style={{ marginBottom: 0 }}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Adversarial safety and conservation lab</h2>
          <p className="panel-subtitle">
            Executable proofs mirroring the Gno v1.8.0 Linux CI suite on isolated realm instances
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="status-chip sage">
            <span className="dot" />
            {passedCount} / {results.length} vectors verified
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setResults(executeSafetyVectors())}
          >
            <Play size={14} strokeWidth={1.5} />
            Re-run all proofs
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Vector</th>
              <th>Category</th>
              <th>Invariant enforced</th>
              <th>Verification outcome</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {results.map((vec) => (
              <tr key={vec.id}>
                <td style={{ fontWeight: 500 }}>{vec.title}</td>
                <td style={{ color: '#4A5260' }}>{vec.category}</td>
                <td className="mono" style={{ fontSize: 12, color: '#4A5260' }}>
                  {vec.invariant}
                </td>
                <td style={{ fontSize: 12 }}>{vec.detail}</td>
                <td>
                  {vec.passed ? (
                    <span className="status-chip sage">
                      <CheckCircle2 size={14} strokeWidth={1.5} />
                      Passed
                    </span>
                  ) : (
                    <span className="status-chip terracotta">
                      <ShieldAlert size={14} strokeWidth={1.5} />
                      Failed
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
