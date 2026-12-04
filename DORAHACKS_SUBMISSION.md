# DoraHacks Submission — SplitVault (Gnome Tavern Hackathon | Gno.land)

- **Project Name:** SplitVault
- **Tagline:** Programmable 3-tier revenue waterfall and zero-dust 10,000 BPS royalty split realm on Gno.land with priority recoupment, epoch DAO reserve overflow, non-retroactive epoch rotation, SHA-256 hash-chained receipts, and CEI pull withdrawals.
- **GitHub Repository:** `https://github.com/cocvn157/split-vault`
- **Live Interactive Workbench:** `https://cocvn157.github.io/split-vault/`
- **Demo Video (MP4):** `https://cdn.jsdelivr.net/gh/cocvn157/split-vault@media/split-vault-demo.mp4`
- **Gno.land Realm Path (`onyx-1`):** `gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault`
- **Builder Key:** `g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4` (`@cocvn157`)
- **License:** MIT (`2026 Luu Quoc Trung (@cocvn157)`)

---

## Problem & Solution

On-chain royalty splitters and DAO grant treasuries frequently fail in three predictable ways: integer division silently drops rounding dust on odd/prime deposits, recoupment sponsors lack deterministic priority before revenue splits begin, and governance weight updates either break historical accruals or require redeploying a new contract.

**SplitVault** solves all three natively on Gno.land v0.9 with a deterministic 3-tier treasury waterfall:

1. **Tier 1 — Priority Recoupment / Ops Cap (`CreateWaterfall`, `DepositRevenue`)**: 100% of incoming `OriginSend()` `ugnot` flows to `RecoupPayee` until `RecoupedUgnot == RecoupTargetUgnot`. Boundary-crossing deposits atomically finish Tier 1 and cascade the exact excess into Tier 2 in the same transaction.
2. **Tier 2 — Zero-Dust `10,000` BPS Royalty Split (`safeMulDivInt64`)**: Routes excess across `1..12` unique Gno addresses whose integer `Bps` sum strictly to `10000`. Overflow-safe floor math plus deterministic remainder assignment to `Stakeholders[ResidualIndex]` guarantees **strictly `0 ugnot` dust lost** — verified even on `1 ugnot` and prime `1,000,003 ugnot` splits across `3333 / 3333 / 3334` BPS and 12-way max stakeholder sets.
3. **Tier 3 — Epoch Reserve Cap & DAO Overflow**: Optional per-epoch `EpochCapUgnot` routes surplus above the Tier 2 cap directly to `DaoReserve`, resetting cleanly whenever admin rotates epochs.
4. **Non-Retroactive Epoch Rotation (`RotateSplitConfig`) & CEI Pull Withdrawals (`WithdrawShare`)**:
   - Admin rotates BPS weights, stakeholders, residual sink, and epoch cap strictly for future epochs (`EpochVersion++`), never mutating previously accrued balances.
   - `WithdrawShare` enforces `cur.Previous().IsUserCall()` (blocking CodeRealm MITM relays) and executes Checks-Effects-Interactions before `banker.SendCoins`, asserting `TotalClaimable + TotalWithdrawn == TotalDeposited` at every block.
5. **Verification & Workbench**:
   - Linux GitHub Actions CI building Gno `v1.8.0` and running `gno test -root-dir /tmp/gno -v .` (`conclusion=success`).
   - Editorial treasury workbench with interactive 3-tier SVG waterfall diagram, `gnoweb Render(path)` & `GetVaultJSON` / `GetStatsJSON` explorer, 6-vector Adversarial Safety Lab, `54` Vitest tests, `tsc --noEmit` 0 errors, Playwright Chrome desktop & mobile verification, and copy-ready PowerShell `gnokey` commands for `onyx-1`.

---

## Exact `onyx-1` Deployment & Call Commands (`tavern-builder`)

```powershell
# 1. Deploy SplitVault realm
gnokey maketx addpkg `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault" `
  -pkgdir ".\gno\r\cocvn157\splitvault" `
  -max-deposit "50000000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 2. Configure 3-tier waterfall (Tier 1 recoup 500k -> Tier 2 3333/3333/3334 BPS -> Tier 3 DAO cap 1.2M)
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault" `
  -func "CreateWaterfall" `
  -args "Protocol Grants Revenue Waterfall" `
  -args "g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj" `
  -args "500000" `
  -args "g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec:Core Dev:3333,g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4:Design Guild:3333,g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm:Audit Pool:3334" `
  -args "0" `
  -args "1200000" `
  -args "g10p5yt46ypn5wey48zqevauwjlyaghh5vtdz7yg" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 3. Deposit prime revenue (boundary split across Tier 1 -> Tier 2 zero-dust)
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault" `
  -func "DepositRevenue" `
  -args "1" `
  -args "Prime boundary settlement" `
  -send "1200003ugnot" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 4. Rotate future epoch split config without mutating prior accruals
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault" `
  -func "RotateSplitConfig" `
  -args "1" `
  -args "g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec:Core Dev:5000,g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4:Design Guild:3000,g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm:Audit Pool:2000" `
  -args "0" `
  -args "1500000" `
  -args "g10p5yt46ypn5wey48zqevauwjlyaghh5vtdz7yg" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 5. Pull accrued share via CEI WithdrawShare
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault" `
  -func "WithdrawShare" `
  -args "1" `
  -gas-fee 100000ugnot -gas-wanted 5000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 6. Query deterministic gnoweb Render("vault/1")
gnokey query vm/qrender `
  -data "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:vault/1" `
  -remote "https://rpc.onyx.testnets.gno.land:443"
```
