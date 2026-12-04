// Deterministic TypeScript twin of gno/r/cocvn157/splitvault (Gno v0.9 / onyx-1).
// Mirrors exact 3-tier waterfall routing, safeMulDivInt64 BigInt integer math,
// zero-dust residual assignment, non-retroactive epoch rotation, CEI pull withdrawals,
// SHA-256 hash-chained receipts & audits, and gnoweb Render(path).

import { isValidGnoAddress } from './bech32';
import { sha256Hex } from './sha256';

export const REALM_PATH = 'gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault';
export const CHAIN_ID = 'onyx-1';
export const DENOM_UGNOT = 'ugnot';
export const BPS_DENOMINATOR = 10000n;
export const MIN_STAKEHOLDERS = 1;
export const MAX_STAKEHOLDERS = 12;
export const MAX_TITLE_LEN = 96;
export const MAX_LABEL_LEN = 40;
export const MAX_MEMO_LEN = 160;
export const MAX_INT64 = 9223372036854775807n;
export const GENESIS_DIGEST = '0000000000000000000000000000000000000000000000000000000000000000';

export type ActiveTierLabel = 'TIER_1_RECOUP' | 'TIER_2_ROYALTY' | 'TIER_3_OVERFLOW';

export interface Stakeholder {
  address: string;
  label: string;
  bps: number;
  isResidualSink: boolean;
}

export interface EpochConfig {
  version: number;
  effectiveHeight: number;
  residualIndex: number;
  epochCapUgnot: number;
  epochDistributedTier2: number;
  stakeholders: Stakeholder[];
}

export interface DepositReceipt {
  seq: number;
  vaultId: number;
  epochVersion: number;
  height: number;
  depositor: string;
  grossUgnot: number;
  tier1RecoupUgnot: number;
  tier2RoyaltyUgnot: number;
  tier3OverflowUgnot: number;
  residualDustUgnot: number;
  memo: string;
  prevDigest: string;
  digest: string;
  tier2Allocations: { address: string; label: string; amountUgnot: number; dustIncluded: number }[];
}

export interface WaterfallVault {
  id: number;
  title: string;
  admin: string;
  recoupPayee: string;
  recoupTargetUgnot: number;
  recoupedUgnot: number;
  daoReserve: string;
  epochVersion: number;
  currentEpoch: EpochConfig;
  epochHistory: EpochConfig[];
  createdAtBlk: number;
  totalDepositedUgnot: number;
  totalClaimableUgnot: number;
  totalWithdrawnUgnot: number;
  totalTier1Ugnot: number;
  totalTier2Ugnot: number;
  totalTier3Ugnot: number;
  totalDustAssignedUgnot: number;
  depositCount: number;
  participantAddrs: string[];
  receipts: DepositReceipt[];
  latestReceiptDigest: string;
}

export interface AuditEntry {
  seq: number;
  height: number;
  action: string;
  vaultId: number;
  epochVersion: number;
  actor: string;
  amountUgnot: number;
  note: string;
  prevDigest: string;
  digest: string;
}

export interface VaultStats {
  chainId: string;
  blockHeight: number;
  vaultCount: number;
  receiptCount: number;
  auditCount: number;
  totalDepositedUgnot: number;
  totalClaimableUgnot: number;
  totalWithdrawnUgnot: number;
  totalTier1Ugnot: number;
  totalTier2Ugnot: number;
  totalTier3Ugnot: number;
  totalDustAssignedUgnot: number;
  conserved: boolean;
  latestAuditDigest: string;
}

export interface CallContext {
  caller: string;
  sentUgnot?: number;
  isUserCall?: boolean;
}

export interface DemoPersona {
  id: string;
  name: string;
  role: string;
  address: string;
}

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    id: 'admin',
    name: 'Treasury Admin',
    role: 'Vault Admin',
    address: 'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5',
  },
  {
    id: 'recoup',
    name: 'Seed Infra Sponsor',
    role: 'Tier 1 Recoup Payee',
    address: 'g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj',
  },
  {
    id: 'core',
    name: 'Core Protocol Dev',
    role: 'Tier 2 Stakeholder',
    address: 'g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec',
  },
  {
    id: 'builder',
    name: 'Design & Docs Guild',
    role: 'Tier 2 Stakeholder (Builder)',
    address: 'g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4',
  },
  {
    id: 'security',
    name: 'Security Audit Pool',
    role: 'Tier 2 Stakeholder',
    address: 'g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm',
  },
  {
    id: 'dao',
    name: 'DAO Reserve Multisig',
    role: 'Tier 3 Overflow Reserve',
    address: 'g10p5yt46ypn5wey48zqevauwjlyaghh5vtdz7yg',
  },
];

function req(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(msg);
  }
}

export function safeAdd(a: number, b: number): number {
  req(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0, 'negative ugnot amount not permitted');
  const sum = BigInt(a) + BigInt(b);
  req(sum <= MAX_INT64, 'int64 overflow in ugnot accounting');
  return Number(sum);
}

export function safeSub(a: number, b: number): number {
  req(Number.isInteger(a) && Number.isInteger(b) && b >= 0 && a >= b, 'int64 underflow in ugnot accounting');
  return a - b;
}

export function safeMulDivInt64(amount: number, num: number, denom: number): number {
  req(
    Number.isInteger(amount) && Number.isInteger(num) && Number.isInteger(denom) && amount >= 0 && num >= 0 && denom > 0,
    'invalid mulDiv inputs',
  );
  if (amount === 0 || num === 0) return 0;
  const a = BigInt(amount);
  const n = BigInt(num);
  const d = BigInt(denom);
  const q = a / d;
  const r = a % d;
  req(q <= MAX_INT64 / n, 'int64 overflow in mulDiv quotient');
  req(r <= MAX_INT64 / n, 'int64 overflow in mulDiv remainder');
  const out = q * n + (r * n) / d;
  req(out <= MAX_INT64, 'int64 overflow in mulDiv result');
  return Number(out);
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length <= 14) return addr;
  return `${addr.slice(0, 8)}...${addr.slice(-4)}`;
}

export function shortDigest(digest: string): string {
  if (!digest || digest.length <= 16) return digest;
  return `${digest.slice(0, 10)}...${digest.slice(-6)}`;
}

export function formatUgnot(ugnot: number): string {
  return `${ugnot.toLocaleString('en-US')} ugnot`;
}

export function formatBpsPercent(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = bps % 100;
  return `${whole}.${frac < 10 ? `0${frac}` : frac}%`;
}

export function activeTierLabel(v: WaterfallVault): ActiveTierLabel {
  if (v.recoupedUgnot < v.recoupTargetUgnot) {
    return 'TIER_1_RECOUP';
  }
  if (v.currentEpoch.epochCapUgnot > 0 && v.currentEpoch.epochDistributedTier2 >= v.currentEpoch.epochCapUgnot) {
    return 'TIER_3_OVERFLOW';
  }
  return 'TIER_2_ROYALTY';
}

export function parseStakeholdersSpec(spec: string, residualIndex: number): Stakeholder[] {
  const entries = spec.split(',');
  const out: Stakeholder[] = [];
  let bpsSum = 0;

  for (const raw of entries) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(':');
    let addr = '';
    let label = '';
    let bpsStr = '';

    if (parts.length === 2) {
      addr = parts[0].trim();
      bpsStr = parts[1].trim();
    } else if (parts.length === 3) {
      addr = parts[0].trim();
      label = parts[1].trim();
      bpsStr = parts[2].trim();
    } else {
      throw new Error('invalid stakeholder format; expected addr:bps or addr:label:bps');
    }

    req(isValidGnoAddress(addr), 'invalid stakeholder Gno address');
    req(!out.some((s) => s.address === addr), 'duplicate stakeholder address in split config');
    req(/^\d+$/.test(bpsStr), 'stakeholder bps must be integer 1..10000');

    const bps = Number(bpsStr);
    req(Number.isInteger(bps) && bps >= 1 && bps <= Number(BPS_DENOMINATOR), 'stakeholder bps must be integer 1..10000');

    if (!label) {
      label = shortAddr(addr);
    }
    req(label.length <= MAX_LABEL_LEN, 'stakeholder label must be <= 40 chars');

    bpsSum = safeAdd(bpsSum, bps);
    out.push({
      address: addr,
      label,
      bps,
      isResidualSink: false,
    });
  }

  req(out.length >= MIN_STAKEHOLDERS && out.length <= MAX_STAKEHOLDERS, 'waterfall requires 1..12 stakeholders');
  req(bpsSum === Number(BPS_DENOMINATOR), 'stakeholder bps must sum strictly to 10000');
  req(Number.isInteger(residualIndex) && residualIndex >= 0 && residualIndex < out.length, 'residualIndex out of stakeholder bounds');
  out[residualIndex].isResidualSink = true;
  return out;
}

export class SplitVaultRealm {
  private vaults = new Map<number, WaterfallVault>();
  private claimable = new Map<string, number>();
  private withdrawn = new Map<string, number>();
  private audits: AuditEntry[] = [];
  private walletBalances = new Map<string, number>();
  private realmBalanceUgnot = 0;

  private nextVaultSeq = 0;
  private nextReceiptSeq = 0;
  private nextAuditSeq = 0;
  private latestAuditDigest = GENESIS_DIGEST;
  private blockHeight = 148200;

  private totalDepositedUgnot = 0;
  private totalClaimableUgnot = 0;
  private totalWithdrawnUgnot = 0;
  private totalTier1Ugnot = 0;
  private totalTier2Ugnot = 0;
  private totalTier3Ugnot = 0;
  private totalDustAssignedUgnot = 0;
  private totalReceiptCount = 0;

  constructor(initialBlockHeight = 148200) {
    this.blockHeight = initialBlockHeight;
    for (const p of DEMO_PERSONAS) {
      this.walletBalances.set(p.address, 5000000);
    }
  }

  getBlockHeight(): number {
    return this.blockHeight;
  }

  advanceBlocks(delta: number): number {
    req(Number.isInteger(delta) && delta >= 1 && delta <= 1000000, 'block delta must be 1..1000000');
    this.blockHeight += delta;
    return this.blockHeight;
  }

  getWalletBalance(addr: string): number {
    return this.walletBalances.get(addr) ?? 0;
  }

  getRealmBalance(): number {
    return this.realmBalanceUgnot;
  }

  private ledgerKey(vaultId: number, addr: string): string {
    return `${String(vaultId).padStart(20, '0')}:${addr}`;
  }

  private mustGetVault(vaultId: number): WaterfallVault {
    const v = this.vaults.get(vaultId);
    req(Boolean(v), 'vault not found');
    return v!;
  }

  private ensureParticipant(v: WaterfallVault, addr: string): void {
    if (!v.participantAddrs.includes(addr)) {
      v.participantAddrs.push(addr);
    }
  }

  private addClaimable(v: WaterfallVault, addr: string, amount: number): void {
    if (amount <= 0) return;
    this.ensureParticipant(v, addr);
    const key = this.ledgerKey(v.id, addr);
    const cur = this.claimable.get(key) ?? 0;
    this.claimable.set(key, safeAdd(cur, amount));
    v.totalClaimableUgnot = safeAdd(v.totalClaimableUgnot, amount);
    this.totalClaimableUgnot = safeAdd(this.totalClaimableUgnot, amount);
  }

  private assertVaultConservation(v: WaterfallVault): void {
    const lhs = safeAdd(v.totalClaimableUgnot, v.totalWithdrawnUgnot);
    req(lhs === v.totalDepositedUgnot, 'vault ledger conservation invariant violated');
  }

  private assertGlobalConservation(): void {
    const lhs = safeAdd(this.totalClaimableUgnot, this.totalWithdrawnUgnot);
    req(lhs === this.totalDepositedUgnot, 'global ledger conservation invariant violated');
    req(this.realmBalanceUgnot === this.totalClaimableUgnot, 'realm bank balance does not match claimable ledger');
  }

  private appendReceipt(
    v: WaterfallVault,
    depositor: string,
    gross: number,
    t1: number,
    t2: number,
    t3: number,
    dust: number,
    memo: string,
    tier2Allocations: DepositReceipt['tier2Allocations'],
  ): DepositReceipt {
    this.nextReceiptSeq += 1;
    const seq = this.nextReceiptSeq;
    const prev = v.latestReceiptDigest;
    const payload = `splitvault:receipt:v1|${prev}|${seq}|${v.id}|${v.epochVersion}|${this.blockHeight}|${depositor}|${gross}|${t1}|${t2}|${t3}|${dust}|${memo}`;
    const digest = sha256Hex(payload);

    const rec: DepositReceipt = {
      seq,
      vaultId: v.id,
      epochVersion: v.epochVersion,
      height: this.blockHeight,
      depositor,
      grossUgnot: gross,
      tier1RecoupUgnot: t1,
      tier2RoyaltyUgnot: t2,
      tier3OverflowUgnot: t3,
      residualDustUgnot: dust,
      memo,
      prevDigest: prev,
      digest,
      tier2Allocations,
    };
    v.receipts.push(rec);
    v.latestReceiptDigest = digest;
    this.totalReceiptCount += 1;
    return rec;
  }

  private appendAudit(
    action: string,
    vaultId: number,
    epochVer: number,
    actor: string,
    amountUgnot: number,
    note: string,
  ): AuditEntry {
    this.nextAuditSeq += 1;
    const seq = this.nextAuditSeq;
    const prev = this.latestAuditDigest;
    const payload = `splitvault:audit:v1|${prev}|${seq}|${this.blockHeight}|${action}|${vaultId}|${epochVer}|${actor}|${amountUgnot}|${note}`;
    const digest = sha256Hex(payload);

    const entry: AuditEntry = {
      seq,
      height: this.blockHeight,
      action,
      vaultId,
      epochVersion: epochVer,
      actor,
      amountUgnot,
      note,
      prevDigest: prev,
      digest,
    };
    this.audits.push(entry);
    this.latestAuditDigest = digest;
    return entry;
  }

  createWaterfall(
    ctx: CallContext,
    title: string,
    recoupPayeeStr: string,
    recoupTargetUgnot: number,
    stakeholdersSpec: string,
    residualIndex: number,
    epochCapUgnot: number,
    daoReserveStr: string,
  ): number {
    req(ctx.isUserCall !== false, 'CreateWaterfall must be called directly by an EOA (maketx call)');
    req(isValidGnoAddress(ctx.caller), 'invalid admin address');
    req((ctx.sentUgnot ?? 0) === 0, 'CreateWaterfall does not accept attached ugnot; use DepositRevenue');

    const cleanTitle = title.trim();
    req(cleanTitle.length >= 3 && cleanTitle.length <= MAX_TITLE_LEN, 'title must be 3..96 chars');

    req(Number.isInteger(recoupTargetUgnot) && recoupTargetUgnot >= 0, 'recoupTargetUgnot cannot be negative');
    const trimmedRecoup = recoupPayeeStr.trim();
    let recoupPayee = '';
    if (recoupTargetUgnot > 0) {
      req(isValidGnoAddress(trimmedRecoup), 'valid recoupPayee address required when recoupTargetUgnot > 0');
      recoupPayee = trimmedRecoup;
    } else if (trimmedRecoup !== '') {
      req(isValidGnoAddress(trimmedRecoup), 'invalid optional recoupPayee address');
      recoupPayee = trimmedRecoup;
    }

    req(Number.isInteger(epochCapUgnot) && epochCapUgnot >= 0, 'epochCapUgnot cannot be negative');
    const trimmedDao = daoReserveStr.trim();
    let daoReserve = '';
    if (epochCapUgnot > 0) {
      req(isValidGnoAddress(trimmedDao), 'valid daoReserve address required when epochCapUgnot > 0');
      daoReserve = trimmedDao;
    } else if (trimmedDao !== '') {
      req(isValidGnoAddress(trimmedDao), 'invalid optional daoReserve address');
      daoReserve = trimmedDao;
    }

    const stakeholders = parseStakeholdersSpec(stakeholdersSpec, residualIndex);
    this.nextVaultSeq += 1;
    const vaultId = this.nextVaultSeq;

    const epoch1: EpochConfig = {
      version: 1,
      effectiveHeight: this.blockHeight,
      residualIndex,
      epochCapUgnot,
      epochDistributedTier2: 0,
      stakeholders,
    };

    const v: WaterfallVault = {
      id: vaultId,
      title: cleanTitle,
      admin: ctx.caller,
      recoupPayee,
      recoupTargetUgnot,
      recoupedUgnot: 0,
      daoReserve,
      epochVersion: 1,
      currentEpoch: epoch1,
      epochHistory: [epoch1],
      createdAtBlk: this.blockHeight,
      totalDepositedUgnot: 0,
      totalClaimableUgnot: 0,
      totalWithdrawnUgnot: 0,
      totalTier1Ugnot: 0,
      totalTier2Ugnot: 0,
      totalTier3Ugnot: 0,
      totalDustAssignedUgnot: 0,
      depositCount: 0,
      participantAddrs: [],
      receipts: [],
      latestReceiptDigest: GENESIS_DIGEST,
    };

    if (recoupPayee) this.ensureParticipant(v, recoupPayee);
    for (const s of stakeholders) this.ensureParticipant(v, s.address);
    if (daoReserve) this.ensureParticipant(v, daoReserve);

    this.assertVaultConservation(v);
    this.vaults.set(vaultId, v);

    this.appendAudit(
      'WATERFALL_CREATED',
      vaultId,
      1,
      ctx.caller,
      0,
      `recoup=${recoupTargetUgnot} stakeholders=${stakeholders.length} residual=${residualIndex} cap=${epochCapUgnot}`,
    );

    return vaultId;
  }

  depositRevenue(ctx: CallContext, vaultId: number, memo: string): DepositReceipt {
    req(ctx.isUserCall !== false, 'DepositRevenue must be called directly by an EOA (maketx call)');
    req(isValidGnoAddress(ctx.caller), 'invalid depositor address');

    const v = this.mustGetVault(vaultId);
    const cleanMemo = memo.trim();
    req(cleanMemo.length <= MAX_MEMO_LEN, 'memo must be <= 160 chars');

    const gross = ctx.sentUgnot ?? 0;
    req(Number.isInteger(gross) && gross > 0, 'DepositRevenue requires positive attached ugnot');

    // Tier 1: Priority Recoupment / Ops Cap
    let tier1Amt = 0;
    const recoupRemaining = safeSub(v.recoupTargetUgnot, v.recoupedUgnot);
    if (recoupRemaining > 0) {
      tier1Amt = gross <= recoupRemaining ? gross : recoupRemaining;
      v.recoupedUgnot = safeAdd(v.recoupedUgnot, tier1Amt);
      this.addClaimable(v, v.recoupPayee, tier1Amt);
    }

    const afterTier1 = safeSub(gross, tier1Amt);

    // Tier 2 (Zero-Dust 10,000 BPS Split) vs Tier 3 (DAO Reserve Cap & Overflow)
    let tier2Amt = 0;
    let tier3Amt = 0;
    let residualDust = 0;
    const tier2Allocations: DepositReceipt['tier2Allocations'] = [];

    if (afterTier1 > 0) {
      if (v.currentEpoch.epochCapUgnot > 0) {
        const capRemaining = safeSub(v.currentEpoch.epochCapUgnot, v.currentEpoch.epochDistributedTier2);
        if (afterTier1 <= capRemaining) {
          tier2Amt = afterTier1;
        } else {
          tier2Amt = capRemaining;
          tier3Amt = safeSub(afterTier1, capRemaining);
        }
      } else {
        tier2Amt = afterTier1;
      }
    }

    if (tier2Amt > 0) {
      v.currentEpoch.epochDistributedTier2 = safeAdd(v.currentEpoch.epochDistributedTier2, tier2Amt);
      const stakeholders = v.currentEpoch.stakeholders;
      const shares: number[] = new Array(stakeholders.length).fill(0);
      let allocated = 0;

      for (let i = 0; i < stakeholders.length; i++) {
        const share = safeMulDivInt64(tier2Amt, stakeholders[i].bps, Number(BPS_DENOMINATOR));
        shares[i] = share;
        allocated = safeAdd(allocated, share);
      }

      residualDust = safeSub(tier2Amt, allocated);
      const rIdx = v.currentEpoch.residualIndex;
      if (residualDust > 0) {
        shares[rIdx] = safeAdd(shares[rIdx], residualDust);
      }

      let tier2Check = 0;
      for (let i = 0; i < stakeholders.length; i++) {
        const dustInc = i === rIdx ? residualDust : 0;
        tier2Allocations.push({
          address: stakeholders[i].address,
          label: stakeholders[i].label,
          amountUgnot: shares[i],
          dustIncluded: dustInc,
        });
        if (shares[i] > 0) {
          this.addClaimable(v, stakeholders[i].address, shares[i]);
          tier2Check = safeAdd(tier2Check, shares[i]);
        }
      }
      req(tier2Check === tier2Amt, 'zero-dust Tier 2 distribution mismatch');
    }

    if (tier3Amt > 0) {
      req(isValidGnoAddress(v.daoReserve), 'daoReserve must be valid for Tier 3 overflow');
      this.addClaimable(v, v.daoReserve, tier3Amt);
    }

    req(safeAdd(safeAdd(tier1Amt, tier2Amt), tier3Amt) === gross, 'tier sum mismatch');

    this.realmBalanceUgnot = safeAdd(this.realmBalanceUgnot, gross);
    const callerBal = this.walletBalances.get(ctx.caller) ?? 0;
    if (callerBal >= gross) {
      this.walletBalances.set(ctx.caller, callerBal - gross);
    }

    v.totalDepositedUgnot = safeAdd(v.totalDepositedUgnot, gross);
    v.totalTier1Ugnot = safeAdd(v.totalTier1Ugnot, tier1Amt);
    v.totalTier2Ugnot = safeAdd(v.totalTier2Ugnot, tier2Amt);
    v.totalTier3Ugnot = safeAdd(v.totalTier3Ugnot, tier3Amt);
    v.totalDustAssignedUgnot = safeAdd(v.totalDustAssignedUgnot, residualDust);
    v.depositCount += 1;

    this.totalDepositedUgnot = safeAdd(this.totalDepositedUgnot, gross);
    this.totalTier1Ugnot = safeAdd(this.totalTier1Ugnot, tier1Amt);
    this.totalTier2Ugnot = safeAdd(this.totalTier2Ugnot, tier2Amt);
    this.totalTier3Ugnot = safeAdd(this.totalTier3Ugnot, tier3Amt);
    this.totalDustAssignedUgnot = safeAdd(this.totalDustAssignedUgnot, residualDust);

    this.assertVaultConservation(v);
    this.assertGlobalConservation();

    const receipt = this.appendReceipt(
      v,
      ctx.caller,
      gross,
      tier1Amt,
      tier2Amt,
      tier3Amt,
      residualDust,
      cleanMemo,
      tier2Allocations,
    );

    this.appendAudit(
      'REVENUE_DEPOSITED',
      vaultId,
      v.epochVersion,
      ctx.caller,
      gross,
      `t1=${tier1Amt} t2=${tier2Amt} t3=${tier3Amt} dust=${residualDust} receipt=${shortDigest(receipt.digest)}`,
    );

    return receipt;
  }

  rotateSplitConfig(
    ctx: CallContext,
    vaultId: number,
    stakeholdersSpec: string,
    residualIndex: number,
    newEpochCapUgnot: number,
    newDaoReserveStr: string,
  ): number {
    req(ctx.isUserCall !== false, 'RotateSplitConfig must be called directly by an EOA');
    req((ctx.sentUgnot ?? 0) === 0, 'RotateSplitConfig does not accept attached ugnot');

    const v = this.mustGetVault(vaultId);
    req(ctx.caller === v.admin, 'only vault admin can rotate split config');
    req(Number.isInteger(newEpochCapUgnot) && newEpochCapUgnot >= 0, 'newEpochCapUgnot cannot be negative');

    const trimmedDao = newDaoReserveStr.trim();
    if (trimmedDao !== '') {
      req(isValidGnoAddress(trimmedDao), 'invalid newDaoReserve address');
      v.daoReserve = trimmedDao;
      this.ensureParticipant(v, trimmedDao);
    }
    if (newEpochCapUgnot > 0) {
      req(isValidGnoAddress(v.daoReserve), 'valid daoReserve required when newEpochCapUgnot > 0');
    }

    const stakeholders = parseStakeholdersSpec(stakeholdersSpec, residualIndex);
    v.epochVersion += 1;

    const nextEpoch: EpochConfig = {
      version: v.epochVersion,
      effectiveHeight: this.blockHeight,
      residualIndex,
      epochCapUgnot: newEpochCapUgnot,
      epochDistributedTier2: 0,
      stakeholders,
    };

    v.currentEpoch = nextEpoch;
    v.epochHistory.push(nextEpoch);
    for (const s of stakeholders) {
      this.ensureParticipant(v, s.address);
    }

    this.assertVaultConservation(v);
    this.assertGlobalConservation();

    this.appendAudit(
      'SPLIT_ROTATED',
      vaultId,
      v.epochVersion,
      ctx.caller,
      0,
      `epoch=${v.epochVersion} stakeholders=${stakeholders.length} residual=${residualIndex} cap=${newEpochCapUgnot}`,
    );

    return v.epochVersion;
  }

  withdrawShare(ctx: CallContext, vaultId: number): number {
    req(ctx.isUserCall !== false, 'WithdrawShare must be called directly by an EOA');
    req(isValidGnoAddress(ctx.caller), 'invalid caller address');
    req((ctx.sentUgnot ?? 0) === 0, 'WithdrawShare does not accept attached ugnot');

    const v = this.mustGetVault(vaultId);
    const key = this.ledgerKey(vaultId, ctx.caller);
    const amount = this.claimable.get(key) ?? 0;
    req(amount > 0, 'no claimable share remaining for caller');

    // Checks-Effects-Interactions
    this.claimable.set(key, 0);
    this.withdrawn.set(key, safeAdd(this.withdrawn.get(key) ?? 0, amount));

    v.totalClaimableUgnot = safeSub(v.totalClaimableUgnot, amount);
    v.totalWithdrawnUgnot = safeAdd(v.totalWithdrawnUgnot, amount);
    this.totalClaimableUgnot = safeSub(this.totalClaimableUgnot, amount);
    this.totalWithdrawnUgnot = safeAdd(this.totalWithdrawnUgnot, amount);

    req(this.realmBalanceUgnot >= amount, 'realm treasury deficit');
    this.realmBalanceUgnot = safeSub(this.realmBalanceUgnot, amount);
    this.walletBalances.set(ctx.caller, safeAdd(this.walletBalances.get(ctx.caller) ?? 0, amount));

    this.assertVaultConservation(v);
    this.assertGlobalConservation();

    this.appendAudit('SHARE_WITHDRAWN', vaultId, v.epochVersion, ctx.caller, amount, v.title);
    return amount;
  }

  getClaimable(vaultId: number, addr: string): number {
    const clean = addr.trim();
    if (!isValidGnoAddress(clean)) return 0;
    return this.claimable.get(this.ledgerKey(vaultId, clean)) ?? 0;
  }

  getWithdrawn(vaultId: number, addr: string): number {
    const clean = addr.trim();
    if (!isValidGnoAddress(clean)) return 0;
    return this.withdrawn.get(this.ledgerKey(vaultId, clean)) ?? 0;
  }

  listVaults(): WaterfallVault[] {
    return Array.from(this.vaults.values()).sort((a, b) => a.id - b.id);
  }

  getVault(vaultId: number): WaterfallVault | undefined {
    return this.vaults.get(vaultId);
  }

  listAudits(): AuditEntry[] {
    return [...this.audits].reverse();
  }

  getStats(): VaultStats {
    return {
      chainId: CHAIN_ID,
      blockHeight: this.blockHeight,
      vaultCount: this.vaults.size,
      receiptCount: this.totalReceiptCount,
      auditCount: this.audits.length,
      totalDepositedUgnot: this.totalDepositedUgnot,
      totalClaimableUgnot: this.totalClaimableUgnot,
      totalWithdrawnUgnot: this.totalWithdrawnUgnot,
      totalTier1Ugnot: this.totalTier1Ugnot,
      totalTier2Ugnot: this.totalTier2Ugnot,
      totalTier3Ugnot: this.totalTier3Ugnot,
      totalDustAssignedUgnot: this.totalDustAssignedUgnot,
      conserved: safeAdd(this.totalClaimableUgnot, this.totalWithdrawnUgnot) === this.totalDepositedUgnot,
      latestAuditDigest: this.latestAuditDigest,
    };
  }

  getStatsJSON(): string {
    return JSON.stringify(this.getStats());
  }

  getVaultJSON(vaultId: number): string {
    const v = this.mustGetVault(vaultId);
    const payload = {
      id: v.id,
      title: v.title,
      admin: v.admin,
      activeTier: activeTierLabel(v),
      recoupPayee: v.recoupPayee,
      recoupTargetUgnot: v.recoupTargetUgnot,
      recoupedUgnot: v.recoupedUgnot,
      daoReserve: v.daoReserve,
      epochVersion: v.epochVersion,
      epochCapUgnot: v.currentEpoch.epochCapUgnot,
      epochDistributedTier2: v.currentEpoch.epochDistributedTier2,
      residualIndex: v.currentEpoch.residualIndex,
      createdAtBlk: v.createdAtBlk,
      totalDepositedUgnot: v.totalDepositedUgnot,
      totalClaimableUgnot: v.totalClaimableUgnot,
      totalWithdrawnUgnot: v.totalWithdrawnUgnot,
      totalTier1Ugnot: v.totalTier1Ugnot,
      totalTier2Ugnot: v.totalTier2Ugnot,
      totalTier3Ugnot: v.totalTier3Ugnot,
      totalDustAssignedUgnot: v.totalDustAssignedUgnot,
      depositCount: v.depositCount,
      conserved: safeAdd(v.totalClaimableUgnot, v.totalWithdrawnUgnot) === v.totalDepositedUgnot,
      latestReceiptDigest: v.latestReceiptDigest,
      stakeholders: v.currentEpoch.stakeholders,
      participants: v.participantAddrs.map((addr) => ({
        address: addr,
        claimableUgnot: this.getClaimable(v.id, addr),
        withdrawnUgnot: this.getWithdrawn(v.id, addr),
      })),
      receipts: v.receipts.map((r) => ({
        seq: r.seq,
        epochVersion: r.epochVersion,
        height: r.height,
        depositor: r.depositor,
        grossUgnot: r.grossUgnot,
        tier1RecoupUgnot: r.tier1RecoupUgnot,
        tier2RoyaltyUgnot: r.tier2RoyaltyUgnot,
        tier3OverflowUgnot: r.tier3OverflowUgnot,
        residualDustUgnot: r.residualDustUgnot,
        memo: r.memo,
        prevDigest: r.prevDigest,
        digest: r.digest,
      })),
    };
    return JSON.stringify(payload);
  }

  render(path: string): string {
    const clean = path.trim().replace(/^\/+|\/+$/g, '');
    if (clean === '') return this.renderHome();

    const parts = clean.split('/');
    if (parts.length === 2 && parts[0] === 'vault') {
      const id = Number(parts[1]);
      if (!Number.isInteger(id) || id <= 0) {
        return '# 404 — Invalid Vault ID\n\nExpected `/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:vault/<id>`.';
      }
      return this.renderVault(id);
    }
    if (parts.length === 1 && parts[0] === 'audit') {
      return this.renderAudit();
    }
    if (parts.length === 1 && parts[0] === 'safety') {
      return this.renderSafety();
    }
    return '# 404 — Route Not Found\n\nAvailable routes: `/`, `vault/<id>`, `audit`, `safety`.';
  }

  private renderHome(): string {
    const lines: string[] = [
      '# SplitVault — Programmable 3-Tier Revenue Waterfall & Zero-Dust Royalty Realm',
      '',
      'Deterministic multi-tier treasury accounting on Gno.land: Priority Recoupment (Tier 1), Zero-Dust 10,000 BPS Royalty Split (Tier 2), and Epoch DAO Reserve Overflow (Tier 3) with non-retroactive epoch rotation and CEI pull withdrawals.',
      '',
      '| Treasury Metric | Value |',
      '|---|---|',
      `| Chain / Block Height | \`${CHAIN_ID}\` @ \`#${this.blockHeight}\` |`,
      `| Waterfalls / Receipts / Audit Events | \`${this.vaults.size}\` vaults · \`${this.totalReceiptCount}\` receipts · \`${this.audits.length}\` events |`,
      `| Total Deposited | \`${this.totalDepositedUgnot} ugnot\` |`,
      `| Claimable Pull Balances | \`${this.totalClaimableUgnot} ugnot\` |`,
      `| Withdrawn Payouts | \`${this.totalWithdrawnUgnot} ugnot\` |`,
      `| Tier 1 Recoup / Tier 2 Split / Tier 3 Reserve | \`${this.totalTier1Ugnot}\` / \`${this.totalTier2Ugnot}\` / \`${this.totalTier3Ugnot} ugnot\` |`,
      `| Deterministic Residual Dust Routed | \`${this.totalDustAssignedUgnot} ugnot\` (\`0 ugnot\` lost) |`,
      `| Audit Chain Head | \`${shortDigest(this.latestAuditDigest)}\` |`,
      '',
      '## Navigation',
      '',
      '- [Audit Trail (:audit)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:audit)',
      '- [Safety & Zero-Dust Invariants (:safety)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:safety)',
      '',
      '## Active Revenue Waterfalls',
      '',
    ];

    const list = this.listVaults();
    if (list.length === 0) {
      lines.push('_No revenue waterfalls configured yet. Call `CreateWaterfall` to register a 3-tier split schedule._', '');
    } else {
      lines.push('| Vault | Title | Active Tier | Epoch | Recoup Progress | Deposited | Claimable | Withdrawn | Detail |');
      lines.push('|---|---|---|---|---|---|---|---|---|');
      for (const v of list) {
        lines.push(
          `| #${v.id} | ${v.title} | \`${activeTierLabel(v)}\` | v${v.epochVersion} | ${v.recoupedUgnot} / ${v.recoupTargetUgnot} | ${v.totalDepositedUgnot} | ${v.totalClaimableUgnot} | ${v.totalWithdrawnUgnot} | [View](:vault/${v.id}) |`,
        );
      }
      lines.push('');
    }

    lines.push('## Recent Audit Events', '');
    lines.push(this.renderAuditTable(6));
    return lines.join('\n');
  }

  private renderVault(id: number): string {
    const v = this.vaults.get(id);
    if (!v) {
      return `# 404 — Vault #${id} Not Found\n\n[Back to SplitVault](:)`;
    }

    const recoupCol =
      v.recoupTargetUgnot > 0
        ? `\`${shortAddr(v.recoupPayee)}\` — ${v.recoupedUgnot} / ${v.recoupTargetUgnot} ugnot`
        : 'Disabled (0 ugnot target)';
    const daoCol =
      v.currentEpoch.epochCapUgnot > 0
        ? `\`${shortAddr(v.daoReserve)}\` — ${v.currentEpoch.epochDistributedTier2} / ${v.currentEpoch.epochCapUgnot} ugnot cap used (${v.totalTier3Ugnot} overflow)`
        : 'Uncapped (Tier 3 inactive)';

    const lines: string[] = [
      `# Vault #${v.id} — ${v.title}`,
      '',
      '| Waterfall Parameter | Value |',
      '|---|---|',
      `| Active Tier / Epoch Version | \`${activeTierLabel(v)}\` · Epoch \`v${v.epochVersion}\` (since \`#${v.currentEpoch.effectiveHeight}\`) |`,
      `| Vault Admin | \`${v.admin}\` |`,
      `| Tier 1 Priority Recoupment | ${recoupCol} |`,
      `| Tier 3 Epoch Cap & DAO Reserve | ${daoCol} |`,
      `| Tier Breakdown (T1 / T2 / T3) | \`${v.totalTier1Ugnot}\` / \`${v.totalTier2Ugnot}\` / \`${v.totalTier3Ugnot} ugnot\` |`,
      `| Residual Dust Routed | \`${v.totalDustAssignedUgnot} ugnot\` (0 lost) |`,
      `| Conservation (\`Claimable + Withdrawn == Deposited\`) | \`${v.totalClaimableUgnot} + ${v.totalWithdrawnUgnot} == ${v.totalDepositedUgnot} ugnot\` |`,
      `| Receipt Chain Head | \`${shortDigest(v.latestReceiptDigest)}\` (${v.receipts.length} receipts) |`,
      '',
      `## Active Epoch v${v.epochVersion} — Tier 2 Royalty Schedule (10,000 BPS)`,
      '',
      '| # | Stakeholder | Address | BPS | Share | Residual Sink |',
      '|---|---|---|---|---|---|',
    ];

    v.currentEpoch.stakeholders.forEach((st, idx) => {
      lines.push(
        `| ${idx} | ${st.label} | \`${shortAddr(st.address)}\` | ${st.bps} | ${formatBpsPercent(st.bps)} | ${st.isResidualSink ? '`RESIDUAL_SINK`' : '-'} |`,
      );
    });

    lines.push('', '## Participant Pull Balances', '', '| Participant | Claimable | Withdrawn | Lifetime Accrued |', '|---|---|---|---|');
    for (const addr of v.participantAddrs) {
      const cl = this.getClaimable(v.id, addr);
      const wd = this.getWithdrawn(v.id, addr);
      lines.push(`| \`${addr}\` | \`${cl} ugnot\` | \`${wd} ugnot\` | \`${safeAdd(cl, wd)} ugnot\` |`);
    }

    lines.push('', '## Hash-Chained Distribution Receipts', '');
    if (v.receipts.length === 0) {
      lines.push('_No revenue deposits recorded yet._', '');
    } else {
      lines.push('| Receipt | Epoch | Block | Gross | Tier 1 | Tier 2 | Tier 3 | Dust | Digest |');
      lines.push('|---|---|---|---|---|---|---|---|---|');
      for (let i = v.receipts.length - 1; i >= 0; i--) {
        const r = v.receipts[i];
        lines.push(
          `| #${r.seq} | v${r.epochVersion} | #${r.height} | ${r.grossUgnot} | ${r.tier1RecoupUgnot} | ${r.tier2RoyaltyUgnot} | ${r.tier3OverflowUgnot} | ${r.residualDustUgnot} | \`${shortDigest(r.digest)}\` |`,
        );
      }
      lines.push('');
    }

    lines.push('[Back to Dashboard](:) · [Audit Trail](:audit) · [Safety Invariants](:safety)');
    return lines.join('\n');
  }

  private renderAudit(): string {
    return [
      '# SplitVault — SHA-256 Hash-Chained Audit Ledger',
      '',
      `Chain head digest: \`${this.latestAuditDigest}\``,
      '',
      this.renderAuditTable(60),
      '',
      '[Back to Dashboard](:)',
    ].join('\n');
  }

  private renderAuditTable(limit: number): string {
    if (this.audits.length === 0) return '_No audit events recorded._\n';
    const lines = [
      '| Seq | Block | Action | Vault | Epoch | Actor | Amount | Digest |',
      '|---|---|---|---|---|---|---|---|',
    ];
    for (const e of this.listAudits().slice(0, limit)) {
      lines.push(
        `| #${e.seq} | ${e.height} | \`${e.action}\` | #${e.vaultId} | v${e.epochVersion} | \`${shortAddr(e.actor)}\` | ${e.amountUgnot} | \`${shortDigest(e.digest)}\` |`,
      );
    }
    return lines.join('\n');
  }

  private renderSafety(): string {
    return [
      '# SplitVault — Safety & Zero-Dust Conservation Invariants',
      '',
      '1. **3-Tier Atomic Waterfall:** Each `DepositRevenue` atomically fills Tier 1 Priority Recoupment up to `RecoupTargetUgnot`, routes excess into Tier 2 (`10,000` BPS split across `1..12` stakeholders) up to `EpochCapUgnot`, and overflows surplus into Tier 3 `DaoReserve`.',
      '2. **Zero-Dust Integer Math (`safeMulDivInt64`):** Floor shares are computed overflow-safely as `(amount/10000)*bps + ((amount%10000)*bps)/10000`. The exact integer remainder `tier2Amt - sum(floors)` is routed deterministically to `Stakeholders[ResidualIndex]` so strictly `0 ugnot` dust is ever lost — even on 1-ugnot or prime-number deposits.',
      '3. **Non-Retroactive Epoch Rotation (`RotateSplitConfig`):** Updating stakeholder weights or epoch caps increments `EpochVersion++` for future deposits only; previously accrued `claimableByKey` balances are immutable.',
      '4. **Strict Ledger Conservation & CEI Pull Withdrawals:** `TotalClaimable + TotalWithdrawn == TotalDeposited` is asserted on-chain after every vault and global mutation. `WithdrawShare` zeroes claimable state before `banker.SendCoins`.',
      '5. **EOA Direct-Call Boundary & Hash-Chained Receipts:** Every mutating entry point enforces `cur.Previous().IsUserCall()` to block CodeRealm MITM relays, and every deposit appends a SHA-256 hash-chained `DepositReceipt`.',
      '',
      '[Back to Dashboard](:)',
    ].join('\n');
  }
}

export function createSeededRealm(): SplitVaultRealm {
  const realm = new SplitVaultRealm(148200);
  const [admin, recoup, core, builder, security, dao] = DEMO_PERSONAS;

  // Vault #1: Protocol Publishing & Grants Waterfall (live multi-tier demo)
  const spec1 = [
    `${core.address}:Core Protocol Dev:3333`,
    `${builder.address}:Design & Docs Guild:3333`,
    `${security.address}:Security Audit Pool:3334`,
  ].join(',');

  const v1 = realm.createWaterfall(
    { caller: admin.address },
    'Protocol Grants & SDK Revenue Waterfall',
    recoup.address,
    500000,
    spec1,
    0,
    1200000,
    dao.address,
  );

  // Deposit #1: Partial Tier 1 recoupment (300,000 ugnot)
  realm.advanceBlocks(3);
  realm.depositRevenue(
    { caller: security.address, sentUgnot: 300000 },
    v1,
    'Epoch 1 marketplace licensing tranche',
  );

  // Deposit #2: Prime 1,200,003 ugnot crosses Tier 1 boundary -> 200,000 finishes recoup, 1,000,003 splits zero-dust across 3333/3333/3334 (+2 dust to Core)
  realm.advanceBlocks(5);
  realm.depositRevenue(
    { caller: builder.address, sentUgnot: 1200003 },
    v1,
    'Prime boundary settlement (Tier 1 -> Tier 2)',
  );

  // Deposit #3: 320,000 ugnot fills remaining 199,997 of Tier 2 epoch cap and overflows 120,003 into Tier 3 DAO Reserve
  realm.advanceBlocks(4);
  realm.depositRevenue(
    { caller: core.address, sentUgnot: 320000 },
    v1,
    'Q4 enterprise fee sweep (Tier 2 -> Tier 3 overflow)',
  );

  // Core Protocol Dev pulls accrued share via CEI WithdrawShare
  realm.advanceBlocks(2);
  realm.withdrawShare({ caller: core.address }, v1);

  // Vault #2: Creator Collective Direct Royalty Pool (pure Tier 2 uncapped, active in Tier 2)
  const spec2 = [
    `${builder.address}:Lead Author:5500`,
    `${core.address}:Audio & Tooling:2500`,
    `${security.address}:Community Treasury:2000`,
  ].join(',');

  const v2 = realm.createWaterfall(
    { caller: admin.address },
    'Open-Source Audio & Docs Royalty Split',
    recoup.address,
    250000,
    spec2,
    0,
    0,
    '',
  );
  realm.advanceBlocks(2);
  realm.depositRevenue(
    { caller: dao.address, sentUgnot: 150000 },
    v2,
    'Initial subscriber sponsorship (Tier 1 recoup active)',
  );

  return realm;
}
