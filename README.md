# SplitVault — Programmable 3-Tier Revenue Waterfall & Zero-Dust Royalty Split Realm

> **Gnome Tavern Hackathon (Gno.land v0.9 / `onyx-1`)** — Deterministic multi-tier treasury waterfall with Priority Recoupment, Zero-Dust `10,000` BPS Royalty Splitting, Epoch DAO Reserve Overflow, Non-Retroactive Epoch Rotation, SHA-256 Hash-Chained Distribution Receipts, and CEI Pull Withdrawals.

![SplitVault Workbench](demo/screenshot.png)

- **Live Interactive Workbench:** [https://cocvn157.github.io/split-vault/](https://cocvn157.github.io/split-vault/)
- **Demo Video (HD MP4):** [https://cdn.jsdelivr.net/gh/cocvn157/split-vault@media/split-vault-demo.mp4](https://cdn.jsdelivr.net/gh/cocvn157/split-vault@media/split-vault-demo.mp4)
- **Gno.land Realm Path (`onyx-1`):** `gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault`
- **Builder Key:** `g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4` (`@cocvn157`)
- **License:** MIT (`2026 Luu Quoc Trung`)

---

## Architecture & 3-Tier Waterfall Rules

Every `DepositRevenue` transaction routes incoming `OriginSend()` `ugnot` atomically through up to three tiers in a single block:

| Tier | Mechanism | Accounting Guarantee |
|---|---|---|
| **Tier 1 — Priority Recoupment / Ops Cap** | 100% of deposits flow to `RecoupPayee` until `RecoupedUgnot == RecoupTargetUgnot`. | Atomic boundary splitting inside a single deposit: exact remaining recoup fills Tier 1, excess immediately cascades to Tier 2. |
| **Tier 2 — Zero-Dust `10,000` BPS Royalty Split** | Splits across `1..12` stakeholders whose integer `Bps` sum strictly to `10000`. | Uses overflow-safe `safeMulDivInt64(amount, bps, 10000)` + deterministic remainder assignment to `Stakeholders[ResidualIndex]` so **strictly `0 ugnot` dust is ever lost** — even on `1 ugnot` or prime-number deposits (`1,000,003 ugnot` across `3333/3333/3334` BPS). |
| **Tier 3 — Epoch Reserve Cap & DAO Overflow** | Optional `EpochCapUgnot` caps Tier 2 distribution per epoch version and routes surplus to `DaoReserve`. | Reset cleanly when admin rotates to a new epoch version (`EpochVersion++`). |

### Core Safety & Accounting Invariants

1. **Strict Conservation (`TotalClaimable + TotalWithdrawn == TotalDeposited`):** Asserted on-chain after every vault and global mutation (`assertVaultConservation` & `assertGlobalConservation`).
2. **Non-Retroactive Epoch Rotation (`RotateSplitConfig`):** Updating BPS weights, stakeholders, residual sink, or epoch cap increments `EpochVersion++` strictly for future deposits — already-accrued claimable balances are never mutated, and removed stakeholders retain 100% of prior earnings.
3. **Pull-Payment CEI (`WithdrawShare`):** Zeroes `claimableByKey` and updates withdrawn accounting **before** calling `banker.SendCoins`. Double-withdrawals revert immediately.
4. **EOA Direct-Call Boundary:** All four state mutators (`CreateWaterfall`, `DepositRevenue`, `RotateSplitConfig`, `WithdrawShare`) enforce `cur.Previous().IsUserCall()` to block CodeRealm MITM relays.
5. **SHA-256 Hash-Chained Distribution Receipts & Audit Ledger:** Every deposit chains a deterministic SHA-256 `DepositReceipt` off the vault's prior receipt digest alongside a global protocol audit chain.

---

## Repository Layout

```text
gno/r/cocvn157/splitvault/
  gnomod.toml              # Gno v0.9 module manifest
  types.gno                # WaterfallVault, EpochConfig, DepositReceipt, AuditEntry & safeMulDivInt64
  splitvault.gno           # CreateWaterfall, DepositRevenue, RotateSplitConfig, WithdrawShare, JSON queries
  render.gno               # Deterministic gnoweb Render(path): /, vault/<id>, audit, safety
  splitvault_test.gno      # Gno v1.8.0 unit tests (3-tier waterfall, 1-ugnot dust, epoch non-retroactivity, MITM)
.github/workflows/
  gno-ci.yml               # Linux CI building Gno v1.8.0 & running `gno test -root-dir /tmp/gno -v .`
src/
  engine/                  # TypeScript mirror of SplitVault realm, BIP-173 Bech32, SHA-256, gnokey CLI builders
  components/              # Editorial treasury workbench, SVG WaterfallDiagram, RenderExplorer, SafetyLab, CliSourcesHub
  __tests__/               # 54 Vitest unit & React Testing Library integration tests
```

---

## Local Verification

```powershell
# TypeScript strict check
npx.cmd tsc --noEmit

# Run all 54 Vitest tests (40 realm engine + 14 UI integration)
npm.cmd test

# Production build
npm.cmd run build
```

### `onyx-1` Deployment (`gnokey` / `tavern-builder`)

```powershell
gnokey maketx addpkg `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault" `
  -pkgdir ".\gno\r\cocvn157\splitvault" `
  -max-deposit "50000000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

See [DORAHACKS_SUBMISSION.md](DORAHACKS_SUBMISSION.md) for the complete `CreateWaterfall`, `DepositRevenue`, `RotateSplitConfig`, `WithdrawShare`, and `vm/qrender` CLI sequence.
