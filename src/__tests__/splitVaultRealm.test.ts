import { describe, expect, it } from 'vitest';
import { isValidGnoAddress } from '../engine/bech32';
import { sha256Hex } from '../engine/sha256';
import { GNO_SOURCE_FILES } from '../engine/gnoSources';
import {
  buildAddPkgCommand,
  buildCreateWaterfallCommand,
  buildDepositRevenueCommand,
  buildRenderQueryCommand,
  buildRotateSplitCommand,
  buildWithdrawShareCommand,
} from '../engine/gnokeyCli';
import {
  DEMO_PERSONAS,
  GENESIS_DIGEST,
  REALM_PATH,
  SplitVaultRealm,
  activeTierLabel,
  createSeededRealm,
  formatBpsPercent,
  parseStakeholdersSpec,
  safeAdd,
  safeMulDivInt64,
  safeSub,
} from '../engine/splitVaultRealm';

const [admin, recoup, core, builder, security, dao] = DEMO_PERSONAS;

const EXTRA_ADDRS = [
  'g19su5v5mqd4ag099p46au340zal7qj93rqnn9he',
  'g1290xk7y9j206ewwx60swm7s8zssjuw6gnqcu6z',
  'g1w6pep8d2klzdrhhtlqz3y8ev89r9xcrdpwcmz6',
  'g1nw5ttsk0mn5lvqcsr54rw3z3te4h3pvjw5qf0q',
  'g1crxa4el5qy8pk2p4gf84c6tkswgfm24hpmuc9m',
  'g1uhe07rqeyce5qn26va6grr5m4z6u9n7uva4hgk',
  'g1pgtjgvf7fdvx2unl3jv6dv7qehdw0aqpkg6cfe',
  'g19u7yj4nrwp7c49aykxlvhk897tlscxfxft4cgt',
];

const PRIME_SPEC = `${core.address}:Core:3333,${builder.address}:Docs:3333,${security.address}:Audit:3334`;

describe('Bech32, SHA-256 & Integer Math Primitives', () => {
  it('validates all demo persona and extra Gno addresses', () => {
    for (const p of DEMO_PERSONAS) {
      expect(isValidGnoAddress(p.address)).toBe(true);
    }
    for (const a of EXTRA_ADDRS) {
      expect(isValidGnoAddress(a)).toBe(true);
    }
  });

  it('rejects malformed or wrong-checksum Gno addresses', () => {
    expect(isValidGnoAddress('')).toBe(false);
    expect(isValidGnoAddress('g1invalid')).toBe(false);
    expect(isValidGnoAddress('cosmos1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5')).toBe(false);
    // Flip last character -> invalid checksum
    expect(isValidGnoAddress('g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf4')).toBe(false);
  });

  it('produces NIST-standard SHA-256 digests matching Go crypto/sha256', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('computes safeMulDivInt64 without overflow and exact floor rounding', () => {
    expect(safeMulDivInt64(1000003, 3333, 10000)).toBe(333300);
    expect(safeMulDivInt64(1000003, 3334, 10000)).toBe(333401);
    expect(safeMulDivInt64(1, 3334, 10000)).toBe(0);
    expect(safeMulDivInt64(0, 5000, 10000)).toBe(0);
    expect(safeMulDivInt64(199997, 3333, 10000)).toBe(66659);
    expect(safeMulDivInt64(199997, 3334, 10000)).toBe(66678);
  });

  it('throws on negative safeAdd or underflowing safeSub', () => {
    expect(() => safeAdd(-1, 5)).toThrow(/negative/);
    expect(() => safeSub(5, 6)).toThrow(/underflow/);
    expect(formatBpsPercent(3334)).toBe('33.34%');
    expect(formatBpsPercent(505)).toBe('5.05%');
  });

  it('parses stakeholder specs in both addr:bps and addr:label:bps forms', () => {
    const parsed = parseStakeholdersSpec(`${core.address}:6000,${builder.address}:Guild:4000`, 1);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].isResidualSink).toBe(false);
    expect(parsed[1].isResidualSink).toBe(true);
    expect(parsed[1].label).toBe('Guild');
  });
});

describe('SplitVaultRealm — 3-Tier Waterfall Lifecycle & Zero-Dust Math', () => {
  it('routes 100% into Tier 1 until RecoupTargetUgnot is met', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Seed Recoup', recoup.address, 500000, PRIME_SPEC, 0, 1200000, dao.address);
    const rec = r.depositRevenue({ caller: security.address, sentUgnot: 300000 }, vid, 'tranche 1');

    expect(rec.tier1RecoupUgnot).toBe(300000);
    expect(rec.tier2RoyaltyUgnot).toBe(0);
    expect(rec.tier3OverflowUgnot).toBe(0);
    expect(rec.residualDustUgnot).toBe(0);
    expect(r.getClaimable(vid, recoup.address)).toBe(300000);
    expect(activeTierLabel(r.getVault(vid)!)).toBe('TIER_1_RECOUP');
  });

  it('splits recoupment boundary cleanly inside a single atomic deposit', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Boundary Test', recoup.address, 500000, PRIME_SPEC, 0, 1200000, dao.address);
    r.depositRevenue({ caller: security.address, sentUgnot: 300000 }, vid, 'tranche 1');

    // 1,200,003 -> 200,000 completes Tier 1, 1,000,003 splits zero-dust in Tier 2
    const rec2 = r.depositRevenue({ caller: security.address, sentUgnot: 1200003 }, vid, 'boundary');
    expect(rec2.tier1RecoupUgnot).toBe(200000);
    expect(rec2.tier2RoyaltyUgnot).toBe(1000003);
    expect(rec2.tier3OverflowUgnot).toBe(0);
    expect(rec2.residualDustUgnot).toBe(2);

    expect(r.getClaimable(vid, recoup.address)).toBe(500000);
    expect(r.getClaimable(vid, core.address)).toBe(333302);
    expect(r.getClaimable(vid, builder.address)).toBe(333300);
    expect(r.getClaimable(vid, security.address)).toBe(333401);
    expect(activeTierLabel(r.getVault(vid)!)).toBe('TIER_2_ROYALTY');
  });

  it('overflows surplus above EpochCapUgnot into Tier 3 DAO Reserve', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Overflow Vault', recoup.address, 500000, PRIME_SPEC, 0, 1200000, dao.address);
    r.depositRevenue({ caller: security.address, sentUgnot: 300000 }, vid, 'd1');
    r.depositRevenue({ caller: security.address, sentUgnot: 1200003 }, vid, 'd2');

    // Tier 2 remaining cap = 1,200,000 - 1,000,003 = 199,997 -> surplus 300,003 -> Tier 3 DAO
    const rec3 = r.depositRevenue({ caller: security.address, sentUgnot: 500000 }, vid, 'd3');
    expect(rec3.tier1RecoupUgnot).toBe(0);
    expect(rec3.tier2RoyaltyUgnot).toBe(199997);
    expect(rec3.tier3OverflowUgnot).toBe(300003);
    expect(rec3.residualDustUgnot).toBe(1);

    expect(r.getClaimable(vid, dao.address)).toBe(300003);
    expect(r.getClaimable(vid, core.address)).toBe(399962);
    expect(r.getClaimable(vid, builder.address)).toBe(399959);
    expect(r.getClaimable(vid, security.address)).toBe(400079);
    expect(activeTierLabel(r.getVault(vid)!)).toBe('TIER_3_OVERFLOW');
  });

  it('routes 1-ugnot deposit deterministically to residual sink with 0 dust lost', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, '1-Ugnot Pool', '', 0, PRIME_SPEC, 2, 0, '');
    const rec = r.depositRevenue({ caller: recoup.address, sentUgnot: 1 }, vid, '1 ugnot');

    expect(rec.tier2RoyaltyUgnot).toBe(1);
    expect(rec.residualDustUgnot).toBe(1);
    expect(r.getClaimable(vid, core.address)).toBe(0);
    expect(r.getClaimable(vid, builder.address)).toBe(0);
    expect(r.getClaimable(vid, security.address)).toBe(1);
    expect(r.getStats().conserved).toBe(true);
  });

  it('routes prime deposits across all 12 max stakeholders with 0 dust lost and triple-tier sweep', () => {
    const r = new SplitVaultRealm();
    const addrs12 = [core.address, builder.address, security.address, admin.address, ...EXTRA_ADDRS];
    const spec12 = addrs12.map((a, i) => `${a}:S${i + 1}:${i === 11 ? 837 : 833}`).join(',');
    const vid = r.createWaterfall({ caller: admin.address }, '12-Way Triple Sweep', recoup.address, 100000, spec12, 5, 250007, dao.address);

    const rec = r.depositRevenue({ caller: core.address, sentUgnot: 500007 }, vid, 'atomic sweep');
    expect(rec.tier1RecoupUgnot).toBe(100000);
    expect(rec.tier2RoyaltyUgnot).toBe(250007);
    expect(rec.tier3OverflowUgnot).toBe(150000);
    expect(rec.residualDustUgnot).toBeGreaterThan(0);

    const tier2Sum = addrs12.reduce((acc, a) => acc + r.getClaimable(vid, a), 0);
    expect(tier2Sum).toBe(250007);
    expect(r.getClaimable(vid, recoup.address)).toBe(100000);
    expect(r.getClaimable(vid, dao.address)).toBe(150000);
    expect(r.getStats().conserved).toBe(true);
  });

  it('handles 100 consecutive prime-number deposits with zero cumulative rounding loss', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Fuzz Prime Pool', '', 0, PRIME_SPEC, 1, 0, '');
    let expectedTotal = 0;
    const primes = [1, 2, 3, 5, 7, 11, 13, 17, 19, 23, 97, 997, 1009, 7919, 104729];
    for (let i = 0; i < 100; i++) {
      const amt = primes[i % primes.length] + i * 7;
      expectedTotal += amt;
      r.depositRevenue({ caller: recoup.address, sentUgnot: amt }, vid, `p-${i}`);
    }
    const totalClaim =
      r.getClaimable(vid, core.address) +
      r.getClaimable(vid, builder.address) +
      r.getClaimable(vid, security.address);
    expect(totalClaim).toBe(expectedTotal);
    expect(r.getVault(vid)!.totalDepositedUgnot).toBe(expectedTotal);
    expect(r.getStats().conserved).toBe(true);
  });

  it('maintains SHA-256 hash-chained receipt integrity across multiple deposits', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Receipt Chain', '', 0, PRIME_SPEC, 0, 0, '');
    const r1 = r.depositRevenue({ caller: recoup.address, sentUgnot: 10000 }, vid, 'first');
    const r2 = r.depositRevenue({ caller: recoup.address, sentUgnot: 20000 }, vid, 'second');
    const r3 = r.depositRevenue({ caller: recoup.address, sentUgnot: 30000 }, vid, 'third');

    expect(r1.prevDigest).toBe(GENESIS_DIGEST);
    expect(r2.prevDigest).toBe(r1.digest);
    expect(r3.prevDigest).toBe(r2.digest);
    expect(r3.digest).toHaveLength(64);
    expect(r.getVault(vid)!.latestReceiptDigest).toBe(r3.digest);
  });
});

describe('SplitVaultRealm — Non-Retroactive Epoch Rotation & CEI Pull Withdrawals', () => {
  it('rotates split weights strictly for future epochs without mutating prior claimables', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Epoch Vault', '', 0, PRIME_SPEC, 2, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 1000003 }, vid, 'epoch 1');

    const beforeCore = r.getClaimable(vid, core.address);
    const beforeBuilder = r.getClaimable(vid, builder.address);
    const beforeSecurity = r.getClaimable(vid, security.address);
    expect(beforeCore).toBe(333300);
    expect(beforeBuilder).toBe(333300);
    expect(beforeSecurity).toBe(333403);

    // Rotate to Epoch v2: remove builder & security, add recoup with 3000 bps and 100,000 cap
    const v2 = r.rotateSplitConfig(
      { caller: admin.address },
      vid,
      `${core.address}:Core:7000,${recoup.address}:Ops:3000`,
      0,
      100000,
      dao.address,
    );
    expect(v2).toBe(2);

    // Prior balances completely unchanged
    expect(r.getClaimable(vid, builder.address)).toBe(beforeBuilder);
    expect(r.getClaimable(vid, security.address)).toBe(beforeSecurity);

    // Epoch v2 deposit uses new weights + fresh epoch cap
    r.depositRevenue({ caller: security.address, sentUgnot: 150000 }, vid, 'epoch 2');
    expect(r.getClaimable(vid, core.address)).toBe(beforeCore + 70000);
    expect(r.getClaimable(vid, recoup.address)).toBe(30000);
    expect(r.getClaimable(vid, dao.address)).toBe(50000);
    expect(r.getClaimable(vid, builder.address)).toBe(beforeBuilder);
    expect(r.getClaimable(vid, security.address)).toBe(beforeSecurity);

    // Removed stakeholder withdraws full Epoch v1 share
    expect(r.withdrawShare({ caller: builder.address }, vid)).toBe(333300);
    expect(r.getClaimable(vid, builder.address)).toBe(0);
    expect(r.getWithdrawn(vid, builder.address)).toBe(333300);
    expect(r.getStats().conserved).toBe(true);
  });

  it('resets epoch Tier 2 cap counter when rotating to a new epoch version', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Cap Reset', '', 0, PRIME_SPEC, 0, 100000, dao.address);
    r.depositRevenue({ caller: recoup.address, sentUgnot: 150000 }, vid, 'fill cap e1');
    expect(r.getVault(vid)!.totalTier3Ugnot).toBe(50000);
    expect(activeTierLabel(r.getVault(vid)!)).toBe('TIER_3_OVERFLOW');

    r.rotateSplitConfig({ caller: admin.address }, vid, PRIME_SPEC, 0, 200000, '');
    expect(activeTierLabel(r.getVault(vid)!)).toBe('TIER_2_ROYALTY');
    const rec = r.depositRevenue({ caller: recoup.address, sentUgnot: 120000 }, vid, 'e2 under cap');
    expect(rec.tier2RoyaltyUgnot).toBe(120000);
    expect(rec.tier3OverflowUgnot).toBe(0);
  });

  it('enforces CEI pull withdrawal, wallet delta, and blocks double-withdraw', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'CEI Vault', '', 0, `${core.address}:10000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 250000 }, vid, 'seed');

    const beforeBal = r.getWalletBalance(core.address);
    const paid = r.withdrawShare({ caller: core.address }, vid);
    expect(paid).toBe(250000);
    expect(r.getWalletBalance(core.address) - beforeBal).toBe(250000);
    expect(r.getRealmBalance()).toBe(0);
    expect(r.getClaimable(vid, core.address)).toBe(0);
    expect(r.getWithdrawn(vid, core.address)).toBe(250000);

    expect(() => r.withdrawShare({ caller: core.address }, vid)).toThrow(/no claimable share/);
  });

  it('allows multiple consecutive deposits and partial-then-subsequent withdrawals', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Multi Pull', '', 0, `${core.address}:5000,${builder.address}:5000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 100000 }, vid, 'd1');
    expect(r.withdrawShare({ caller: core.address }, vid)).toBe(50000);

    r.depositRevenue({ caller: recoup.address, sentUgnot: 80000 }, vid, 'd2');
    expect(r.withdrawShare({ caller: core.address }, vid)).toBe(40000);
    expect(r.getWithdrawn(vid, core.address)).toBe(90000);
    expect(r.getClaimable(vid, builder.address)).toBe(90000);
    expect(r.getStats().conserved).toBe(true);
  });
});

describe('SplitVaultRealm — Validation Guards & Adversarial Protection', () => {
  it('blocks CodeRealm MITM on CreateWaterfall, DepositRevenue, RotateSplitConfig, and WithdrawShare', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'EOA Only', '', 0, `${core.address}:10000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 50000 }, vid, 'seed');

    expect(() =>
      r.createWaterfall({ caller: admin.address, isUserCall: false }, 'MITM', '', 0, `${core.address}:10000`, 0, 0, ''),
    ).toThrow(/EOA/);
    expect(() =>
      r.depositRevenue({ caller: recoup.address, sentUgnot: 1000, isUserCall: false }, vid, 'mitm'),
    ).toThrow(/EOA/);
    expect(() =>
      r.rotateSplitConfig({ caller: admin.address, isUserCall: false }, vid, `${builder.address}:10000`, 0, 0, ''),
    ).toThrow(/EOA/);
    expect(() =>
      r.withdrawShare({ caller: core.address, isUserCall: false }, vid),
    ).toThrow(/EOA/);
  });

  it('rejects BPS sum != 10000, 0 BPS, duplicate addresses, and >12 stakeholders', () => {
    const r = new SplitVaultRealm();
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Under BPS', '', 0, `${core.address}:5000,${builder.address}:4999`, 0, 0, ''),
    ).toThrow(/10000/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Over BPS', '', 0, `${core.address}:5001,${builder.address}:5000`, 0, 0, ''),
    ).toThrow(/10000/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Zero BPS', '', 0, `${core.address}:10000,${builder.address}:0`, 0, 0, ''),
    ).toThrow(/1..10000/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Dup Addr', '', 0, `${core.address}:5000,${core.address}:5000`, 0, 0, ''),
    ).toThrow(/duplicate/);

    const addrs13 = [core.address, builder.address, security.address, admin.address, recoup.address, ...EXTRA_ADDRS];
    const spec13 = addrs13.map((a, i) => `${a}:${i === 12 ? 4000 : 500}`).join(',');
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Too Many', '', 0, spec13, 0, 0, ''),
    ).toThrow(/1..12/);
  });

  it('rejects invalid residualIndex, missing recoupPayee, missing daoReserve, and short title', () => {
    const r = new SplitVaultRealm();
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Bad Residual', '', 0, `${core.address}:10000`, 1, 0, ''),
    ).toThrow(/residualIndex/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Missing Recoup', '', 1000, `${core.address}:10000`, 0, 0, ''),
    ).toThrow(/recoupPayee/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Missing DAO', '', 0, `${core.address}:10000`, 0, 1000, ''),
    ).toThrow(/daoReserve/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'AB', '', 0, `${core.address}:10000`, 0, 0, ''),
    ).toThrow(/title/);
  });

  it('rejects non-admin RotateSplitConfig, zero deposits, and attached ugnot on non-payable calls', () => {
    const r = new SplitVaultRealm();
    expect(() =>
      r.createWaterfall({ caller: admin.address, sentUgnot: 100 }, 'No Send', '', 0, `${core.address}:10000`, 0, 0, ''),
    ).toThrow(/attached ugnot/);

    const vid = r.createWaterfall({ caller: admin.address }, 'Auth Guard', '', 0, `${core.address}:10000`, 0, 0, '');
    expect(() =>
      r.depositRevenue({ caller: recoup.address, sentUgnot: 0 }, vid, 'zero'),
    ).toThrow(/positive/);
    expect(() =>
      r.rotateSplitConfig({ caller: builder.address }, vid, `${builder.address}:10000`, 0, 0, ''),
    ).toThrow(/only vault admin/);
    expect(() =>
      r.rotateSplitConfig({ caller: admin.address, sentUgnot: 10 }, vid, `${builder.address}:10000`, 0, 0, ''),
    ).toThrow(/attached ugnot/);

    r.depositRevenue({ caller: recoup.address, sentUgnot: 5000 }, vid, 'seed');
    expect(() =>
      r.withdrawShare({ caller: core.address, sentUgnot: 1 }, vid),
    ).toThrow(/attached ugnot/);
  });

  it('rejects missing vaults and invalid address lookup returns 0', () => {
    const r = new SplitVaultRealm();
    expect(() => r.depositRevenue({ caller: core.address, sentUgnot: 100 }, 99, 'missing')).toThrow(/vault not found/);
    expect(() => r.withdrawShare({ caller: core.address }, 99)).toThrow(/vault not found/);
    expect(r.getClaimable(1, 'not-an-address')).toBe(0);
    expect(r.getWithdrawn(1, 'not-an-address')).toBe(0);
  });
});

describe('Render(path), JSON Queries, Seeded State, CLI Builders & Gno Sources', () => {
  it('initializes seeded realm with 2 conserved vaults and valid receipts', () => {
    const r = createSeededRealm();
    const stats = r.getStats();
    expect(stats.vaultCount).toBe(2);
    expect(stats.receiptCount).toBe(4);
    expect(stats.conserved).toBe(true);
    expect(stats.totalClaimableUgnot + stats.totalWithdrawnUgnot).toBe(stats.totalDepositedUgnot);
    expect(stats.totalDustAssignedUgnot).toBeGreaterThan(0);
  });

  it('renders /, vault/1, audit, safety, and 404 routes cleanly', () => {
    const r = createSeededRealm();
    expect(r.render('')).toContain('SplitVault — Programmable 3-Tier Revenue Waterfall');
    expect(r.render('/')).toContain('TIER_3_OVERFLOW');
    expect(r.render('vault/1')).toContain('RESIDUAL_SINK');
    expect(r.render('vault/1')).toContain('Hash-Chained Distribution Receipts');
    expect(r.render('audit')).toContain('SHARE_WITHDRAWN');
    expect(r.render('safety')).toContain('safeMulDivInt64');
    expect(r.render('vault/999')).toContain('404');
    expect(r.render('vault/abc')).toContain('404');
    expect(r.render('unknown/route')).toContain('404');
  });

  it('returns valid deterministic JSON from GetVaultJSON and GetStatsJSON', () => {
    const r = createSeededRealm();
    const vaultObj = JSON.parse(r.getVaultJSON(1));
    const statsObj = JSON.parse(r.getStatsJSON());
    expect(vaultObj.id).toBe(1);
    expect(vaultObj.conserved).toBe(true);
    expect(vaultObj.stakeholders).toHaveLength(3);
    expect(vaultObj.receipts).toHaveLength(3);
    expect(statsObj.vaultCount).toBe(2);
    expect(statsObj.conserved).toBe(true);
  });

  it('generates valid onyx-1 PowerShell gnokey commands targeting the deployed realm path', () => {
    const addpkg = buildAddPkgCommand();
    expect(addpkg).toContain(REALM_PATH);
    expect(addpkg).toContain('-chainid "onyx-1"');
    expect(addpkg).toContain('tavern-builder');

    const createCmd = buildCreateWaterfallCommand({
      title: 'Test',
      recoupPayee: recoup.address,
      recoupTargetUgnot: 100000,
      stakeholdersSpec: PRIME_SPEC,
      residualIndex: 0,
      epochCapUgnot: 500000,
      daoReserve: dao.address,
    });
    expect(createCmd).toContain('-func "CreateWaterfall"');

    expect(buildDepositRevenueCommand(1, 1000003, 'prime')).toContain('-send "1000003ugnot"');
    expect(buildRotateSplitCommand(1, PRIME_SPEC, 0, 500000, dao.address)).toContain('-func "RotateSplitConfig"');
    expect(buildWithdrawShareCommand(1)).toContain('-func "WithdrawShare"');
    expect(buildRenderQueryCommand('vault/1')).toContain(`${REALM_PATH}:vault/1`);
  });

  it('bundles all 5 Gno v0.9 source files with no forbidden Gno-prefixed realm name', () => {
    expect(GNO_SOURCE_FILES).toHaveLength(5);
    const names = GNO_SOURCE_FILES.map((f) => f.filename);
    expect(names).toEqual(['gnomod.toml', 'types.gno', 'splitvault.gno', 'render.gno', 'splitvault_test.gno']);
    expect(GNO_SOURCE_FILES[0].content).toContain(`module = "${REALM_PATH}"`);
    expect(GNO_SOURCE_FILES[0].content).toContain('gno = "0.9"');
    expect(GNO_SOURCE_FILES[2].content).toContain('cur.Previous().IsUserCall()');
    expect(GNO_SOURCE_FILES[4].content).toContain('testing.SetRealm(testing.NewUserRealm(');
  });

  it('advances block height safely and rejects invalid deltas', () => {
    const r = new SplitVaultRealm(100);
    expect(r.advanceBlocks(5)).toBe(105);
    expect(r.getBlockHeight()).toBe(105);
    expect(() => r.advanceBlocks(0)).toThrow(/block delta/);
    expect(() => r.advanceBlocks(-2)).toThrow(/block delta/);
  });

  it('supports optional recoupPayee and daoReserve when targets are 0', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Pure Royalty', '', 0, `${core.address}:10000`, 0, 0, '');
    const rec = r.depositRevenue({ caller: builder.address, sentUgnot: 42000 }, vid, 'direct');
    expect(rec.tier1RecoupUgnot).toBe(0);
    expect(rec.tier2RoyaltyUgnot).toBe(42000);
    expect(rec.tier3OverflowUgnot).toBe(0);
    expect(r.getClaimable(vid, core.address)).toBe(42000);
  });

  it('validates optional recoupPayee and daoReserve when provided with 0 target/cap', () => {
    const r = new SplitVaultRealm();
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Bad Opt Recoup', 'invalid-addr', 0, `${core.address}:10000`, 0, 0, ''),
    ).toThrow(/optional recoupPayee/);
    expect(() =>
      r.createWaterfall({ caller: admin.address }, 'Bad Opt DAO', '', 0, `${core.address}:10000`, 0, 0, 'invalid-addr'),
    ).toThrow(/optional daoReserve/);
  });

  it('rejects invalid stakeholder format and overlong memos or labels', () => {
    const r = new SplitVaultRealm();
    expect(() => parseStakeholdersSpec(`${core.address}`, 0)).toThrow(/invalid stakeholder format/);
    expect(() => parseStakeholdersSpec(`${core.address}:${'A'.repeat(45)}:10000`, 0)).toThrow(/label/);

    const vid = r.createWaterfall({ caller: admin.address }, 'Memo Limit', '', 0, `${core.address}:10000`, 0, 0, '');
    expect(() => r.depositRevenue({ caller: recoup.address, sentUgnot: 100 }, vid, 'm'.repeat(161))).toThrow(/memo/);
  });

  it('retains existing DaoReserve during RotateSplitConfig when newDaoReserveStr is empty', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Keep DAO', '', 0, PRIME_SPEC, 0, 100000, dao.address);
    const v2 = r.rotateSplitConfig({ caller: admin.address }, vid, `${core.address}:10000`, 0, 50000, '');
    expect(v2).toBe(2);
    const rec = r.depositRevenue({ caller: recoup.address, sentUgnot: 80000 }, vid, 'overflow e2');
    expect(rec.tier2RoyaltyUgnot).toBe(50000);
    expect(rec.tier3OverflowUgnot).toBe(30000);
    expect(r.getClaimable(vid, dao.address)).toBe(30000);
  });

  it('allows updating DaoReserve during RotateSplitConfig', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Swap DAO', '', 0, PRIME_SPEC, 0, 0, '');
    r.rotateSplitConfig({ caller: admin.address }, vid, `${core.address}:10000`, 0, 10000, dao.address);
    const rec = r.depositRevenue({ caller: recoup.address, sentUgnot: 25000 }, vid, 'new dao');
    expect(rec.tier3OverflowUgnot).toBe(15000);
    expect(r.getClaimable(vid, dao.address)).toBe(15000);
  });

  it('keeps audit log strictly hash-chained across all lifecycle mutations', () => {
    const r = createSeededRealm();
    const auditsAsc = [...r.listAudits()].reverse();
    expect(auditsAsc.length).toBeGreaterThanOrEqual(7);
    expect(auditsAsc[0].prevDigest).toBe(GENESIS_DIGEST);
    for (let i = 1; i < auditsAsc.length; i++) {
      expect(auditsAsc[i].prevDigest).toBe(auditsAsc[i - 1].digest);
    }
  });

  it('routes 1-ugnot across 12 stakeholders strictly to chosen residualIndex=11', () => {
    const r = new SplitVaultRealm();
    const addrs12 = [core.address, builder.address, security.address, admin.address, ...EXTRA_ADDRS];
    const spec12 = addrs12.map((a, i) => `${a}:S${i + 1}:${i === 11 ? 837 : 833}`).join(',');
    const vid = r.createWaterfall({ caller: admin.address }, '12-Way 1-Ugnot', '', 0, spec12, 11, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 1 }, vid, '1-ugnot-12-way');
    for (let i = 0; i < 11; i++) {
      expect(r.getClaimable(vid, addrs12[i])).toBe(0);
    }
    expect(r.getClaimable(vid, addrs12[11])).toBe(1);
    expect(r.getStats().conserved).toBe(true);
  });

  it('transitions from TIER_1_RECOUP to TIER_2_ROYALTY on exact recoupTarget match', () => {
    const r = new SplitVaultRealm();
    const vid = r.createWaterfall({ caller: admin.address }, 'Exact Recoup', recoup.address, 250000, PRIME_SPEC, 0, 0, '');
    const rec = r.depositRevenue({ caller: core.address, sentUgnot: 250000 }, vid, 'exact');
    expect(rec.tier1RecoupUgnot).toBe(250000);
    expect(rec.tier2RoyaltyUgnot).toBe(0);
    expect(activeTierLabel(r.getVault(vid)!)).toBe('TIER_2_ROYALTY');
  });

  it('isolates ledger balances and receipt chains cleanly across independent vaults', () => {
    const r = new SplitVaultRealm();
    const v1 = r.createWaterfall({ caller: admin.address }, 'Vault One', '', 0, `${core.address}:10000`, 0, 0, '');
    const v2 = r.createWaterfall({ caller: admin.address }, 'Vault Two', '', 0, `${core.address}:10000`, 0, 0, '');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 100000 }, v1, 'v1 dep');
    r.depositRevenue({ caller: recoup.address, sentUgnot: 45000 }, v2, 'v2 dep');
    r.withdrawShare({ caller: core.address }, v1);
    expect(r.getClaimable(v1, core.address)).toBe(0);
    expect(r.getClaimable(v2, core.address)).toBe(45000);
    expect(r.getStats().conserved).toBe(true);
  });

  it('assigns residual dust deterministically across residualIndex 0, 1, and 2', () => {
    for (const rIdx of [0, 1, 2]) {
      const r = new SplitVaultRealm();
      const vid = r.createWaterfall({ caller: admin.address }, `Sink ${rIdx}`, '', 0, PRIME_SPEC, rIdx, 0, '');
      r.depositRevenue({ caller: recoup.address, sentUgnot: 1000003 }, vid, 'prime');
      const expected = [333300, 333300, 333401];
      expected[rIdx] += 2;
      expect(r.getClaimable(vid, core.address)).toBe(expected[0]);
      expect(r.getClaimable(vid, builder.address)).toBe(expected[1]);
      expect(r.getClaimable(vid, security.address)).toBe(expected[2]);
    }
  });

  it('preserves exact integer precision on multi-trillion ugnot treasury deposits', () => {
    const amount = 1000000000003; // > 1 trillion ugnot
    const s0 = safeMulDivInt64(amount, 3333, 10000);
    const s1 = safeMulDivInt64(amount, 3333, 10000);
    const s2 = safeMulDivInt64(amount, 3334, 10000);
    expect(s0).toBe(333300000000);
    expect(s1).toBe(333300000000);
    expect(s2).toBe(333400000001);
    expect(amount - (s0 + s1 + s2)).toBe(2);
  });

  it('renders vault/2 detail with active Tier 1 recoupment progress', () => {
    const r = createSeededRealm();
    const md2 = r.render('vault/2');
    expect(md2).toContain('Vault #2 — Open-Source Audio & Docs Royalty Split');
    expect(md2).toContain('TIER_1_RECOUP');
    expect(md2).toContain('150000 / 250000 ugnot');
  });
});
