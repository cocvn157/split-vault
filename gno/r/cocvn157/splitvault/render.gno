package splitvault

import (
	"chain/runtime"
	"strconv"
	"strings"

	"gno.land/p/nt/ufmt/v0"
)

// Render serves deterministic gnoweb markdown views for:
//   - "" or "/"    : SplitVault dashboard (global conservation ledger & active waterfalls)
//   - "vault/<id>" : Vault detail, 3-tier waterfall routing, active epoch BPS split & receipts
//   - "audit"      : SHA-256 hash-chained protocol audit ledger
//   - "safety"     : Conservation invariant, zero-dust BPS math, non-retroactive epochs & CEI rules
func Render(path string) string {
	clean := strings.Trim(strings.TrimSpace(path), "/")
	if clean == "" {
		return renderHome()
	}

	parts := strings.Split(clean, "/")
	switch {
	case len(parts) == 2 && parts[0] == "vault":
		id, err := strconv.ParseUint(parts[1], 10, 64)
		if err != nil || id == 0 {
			return "# 404 — Invalid Vault ID\n\nExpected `/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:vault/<id>`."
		}
		return renderVault(id)
	case len(parts) == 1 && parts[0] == "audit":
		return renderAudit()
	case len(parts) == 1 && parts[0] == "safety":
		return renderSafety()
	default:
		return "# 404 — Route Not Found\n\nAvailable routes: `/`, `vault/<id>`, `audit`, `safety`."
	}
}

func renderHome() string {
	curHeight := runtime.ChainHeight()
	var sb strings.Builder
	sb.WriteString("# SplitVault — Programmable 3-Tier Revenue Waterfall & Zero-Dust Royalty Realm\n\n")
	sb.WriteString("Deterministic multi-tier treasury accounting on Gno.land: Priority Recoupment (Tier 1), Zero-Dust 10,000 BPS Royalty Split (Tier 2), and Epoch DAO Reserve Overflow (Tier 3) with non-retroactive epoch rotation and CEI pull withdrawals.\n\n")

	sb.WriteString("| Treasury Metric | Value |\n")
	sb.WriteString("|---|---|\n")
	sb.WriteString(ufmt.Sprintf("| Chain / Block Height | `%s` @ `#%d` |\n", runtime.ChainID(), curHeight))
	sb.WriteString(ufmt.Sprintf("| Waterfalls / Receipts / Audit Events | `%d` vaults · `%d` receipts · `%d` events |\n", vaultsByID.Size(), totalReceiptCount, auditsBySeq.Size()))
	sb.WriteString(ufmt.Sprintf("| Total Deposited | `%d ugnot` |\n", totalDepositedUgnot))
	sb.WriteString(ufmt.Sprintf("| Claimable Pull Balances | `%d ugnot` |\n", totalClaimableUgnot))
	sb.WriteString(ufmt.Sprintf("| Withdrawn Payouts | `%d ugnot` |\n", totalWithdrawnUgnot))
	sb.WriteString(ufmt.Sprintf("| Tier 1 Recoup / Tier 2 Split / Tier 3 Reserve | `%d` / `%d` / `%d ugnot` |\n", totalTier1Ugnot, totalTier2Ugnot, totalTier3Ugnot))
	sb.WriteString(ufmt.Sprintf("| Deterministic Residual Dust Routed | `%d ugnot` (`0 ugnot` lost) |\n", totalDustAssignedUgnot))
	sb.WriteString(ufmt.Sprintf("| Audit Chain Head | `%s` |\n\n", shortDigest(latestAuditDigest)))

	sb.WriteString("## Navigation\n\n")
	sb.WriteString("- [Audit Trail (:audit)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:audit)\n")
	sb.WriteString("- [Safety & Zero-Dust Invariants (:safety)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault:safety)\n\n")

	sb.WriteString("## Active Revenue Waterfalls\n\n")
	if vaultsByID.Size() == 0 {
		sb.WriteString("_No revenue waterfalls configured yet. Call `CreateWaterfall` to register a 3-tier split schedule._\n\n")
	} else {
		sb.WriteString("| Vault | Title | Active Tier | Epoch | Recoup Progress | Deposited | Claimable | Withdrawn | Detail |\n")
		sb.WriteString("|---|---|---|---|---|---|---|---|---|\n")
		vaultsByID.ReverseIterate("", "", func(_ string, val any) bool {
			v := val.(*WaterfallVault)
			sb.WriteString(ufmt.Sprintf(
				"| #%d | %s | `%s` | v%d | %d / %d | %d | %d | %d | [View](:vault/%d) |\n",
				v.ID,
				v.Title,
				v.activeTierLabel(),
				v.EpochVersion,
				v.RecoupedUgnot,
				v.RecoupTargetUgnot,
				v.TotalDepositedUgnot,
				v.TotalClaimableUgnot,
				v.TotalWithdrawnUgnot,
				v.ID,
			))
			return false
		})
		sb.WriteString("\n")
	}

	sb.WriteString("## Recent Audit Events\n\n")
	sb.WriteString(renderAuditTable(6))
	return sb.String()
}

func renderVault(id uint64) string {
	val := vaultsByID.Get(padUint64Key(id))
	v, ok := val.(*WaterfallVault)
	if !ok || v == nil {
		return ufmt.Sprintf("# 404 — Vault #%d Not Found\n\n[Back to SplitVault](:)", id)
	}

	recoupCol := "Disabled (0 ugnot target)"
	if v.RecoupTargetUgnot > 0 {
		recoupCol = ufmt.Sprintf("`%s` — %d / %d ugnot", shortAddr(v.RecoupPayee), v.RecoupedUgnot, v.RecoupTargetUgnot)
	}
	daoCol := "Uncapped (Tier 3 inactive)"
	if v.CurrentEpoch.EpochCapUgnot > 0 {
		daoCol = ufmt.Sprintf("`%s` — %d / %d ugnot cap used (%d overflow)", shortAddr(v.DaoReserve), v.CurrentEpoch.EpochDistributedTier2, v.CurrentEpoch.EpochCapUgnot, v.TotalTier3Ugnot)
	}

	var sb strings.Builder
	sb.WriteString(ufmt.Sprintf("# Vault #%d — %s\n\n", v.ID, v.Title))

	sb.WriteString("| Waterfall Parameter | Value |\n")
	sb.WriteString("|---|---|\n")
	sb.WriteString(ufmt.Sprintf("| Active Tier / Epoch Version | `%s` · Epoch `v%d` (since `#%d`) |\n", v.activeTierLabel(), v.EpochVersion, v.CurrentEpoch.EffectiveHeight))
	sb.WriteString(ufmt.Sprintf("| Vault Admin | `%s` |\n", v.Admin.String()))
	sb.WriteString(ufmt.Sprintf("| Tier 1 Priority Recoupment | %s |\n", recoupCol))
	sb.WriteString(ufmt.Sprintf("| Tier 3 Epoch Cap & DAO Reserve | %s |\n", daoCol))
	sb.WriteString(ufmt.Sprintf("| Tier Breakdown (T1 / T2 / T3) | `%d` / `%d` / `%d ugnot` |\n", v.TotalTier1Ugnot, v.TotalTier2Ugnot, v.TotalTier3Ugnot))
	sb.WriteString(ufmt.Sprintf("| Residual Dust Routed | `%d ugnot` (0 lost) |\n", v.TotalDustAssignedUgnot))
	sb.WriteString(ufmt.Sprintf("| Conservation (`Claimable + Withdrawn == Deposited`) | `%d + %d == %d ugnot` |\n", v.TotalClaimableUgnot, v.TotalWithdrawnUgnot, v.TotalDepositedUgnot))
	sb.WriteString(ufmt.Sprintf("| Receipt Chain Head | `%s` (%d receipts) |\n\n", shortDigest(v.LatestReceiptDigest), len(v.Receipts)))

	sb.WriteString(ufmt.Sprintf("## Active Epoch v%d — Tier 2 Royalty Schedule (10,000 BPS)\n\n", v.EpochVersion))
	sb.WriteString("| # | Stakeholder | Address | BPS | Share | Residual Sink |\n")
	sb.WriteString("|---|---|---|---|---|---|\n")
	for i := 0; i < len(v.CurrentEpoch.Stakeholders); i++ {
		st := v.CurrentEpoch.Stakeholders[i]
		sinkLabel := "-"
		if st.IsResidualSink {
			sinkLabel = "`RESIDUAL_SINK`"
		}
		whole := st.Bps / 100
		frac := st.Bps % 100
		fracStr := strconv.FormatInt(frac, 10)
		if frac < 10 {
			fracStr = "0" + fracStr
		}
		sb.WriteString(ufmt.Sprintf(
			"| %d | %s | `%s` | %d | %d.%s%% | %s |\n",
			i,
			st.Label,
			shortAddr(st.Address),
			st.Bps,
			whole,
			fracStr,
			sinkLabel,
		))
	}
	sb.WriteString("\n")

	sb.WriteString("## Participant Pull Balances\n\n")
	sb.WriteString("| Participant | Claimable | Withdrawn | Lifetime Accrued |\n")
	sb.WriteString("|---|---|---|---|\n")
	for i := 0; i < len(v.ParticipantAddrs); i++ {
		addr := v.ParticipantAddrs[i]
		cl := GetClaimable(v.ID, addr.String())
		wd := GetWithdrawn(v.ID, addr.String())
		sb.WriteString(ufmt.Sprintf("| `%s` | `%d ugnot` | `%d ugnot` | `%d ugnot` |\n", addr.String(), cl, wd, safeAddInt64(cl, wd)))
	}
	sb.WriteString("\n")

	sb.WriteString("## Hash-Chained Distribution Receipts\n\n")
	if len(v.Receipts) == 0 {
		sb.WriteString("_No revenue deposits recorded yet._\n\n")
	} else {
		sb.WriteString("| Receipt | Epoch | Block | Gross | Tier 1 | Tier 2 | Tier 3 | Dust | Digest |\n")
		sb.WriteString("|---|---|---|---|---|---|---|---|---|\n")
		for i := len(v.Receipts) - 1; i >= 0; i-- {
			r := v.Receipts[i]
			sb.WriteString(ufmt.Sprintf(
				"| #%d | v%d | #%d | %d | %d | %d | %d | %d | `%s` |\n",
				r.Seq,
				r.EpochVersion,
				r.Height,
				r.GrossUgnot,
				r.Tier1RecoupUgnot,
				r.Tier2RoyaltyUgnot,
				r.Tier3OverflowUgnot,
				r.ResidualDustUgnot,
				shortDigest(r.Digest),
			))
		}
		sb.WriteString("\n")
	}

	sb.WriteString("[Back to Dashboard](:) · [Audit Trail](:audit) · [Safety Invariants](:safety)\n")
	return sb.String()
}

func renderAudit() string {
	var sb strings.Builder
	sb.WriteString("# SplitVault — SHA-256 Hash-Chained Audit Ledger\n\n")
	sb.WriteString(ufmt.Sprintf("Chain head digest: `%s`\n\n", latestAuditDigest))
	sb.WriteString(renderAuditTable(60))
	sb.WriteString("\n[Back to Dashboard](:)\n")
	return sb.String()
}

func renderAuditTable(limit int) string {
	if auditsBySeq.Size() == 0 {
		return "_No audit events recorded._\n"
	}
	var sb strings.Builder
	sb.WriteString("| Seq | Block | Action | Vault | Epoch | Actor | Amount | Digest |\n")
	sb.WriteString("|---|---|---|---|---|---|---|---|\n")
	count := 0
	auditsBySeq.ReverseIterate("", "", func(_ string, val any) bool {
		e := val.(*AuditEntry)
		sb.WriteString(ufmt.Sprintf(
			"| #%d | %d | `%s` | #%d | v%d | `%s` | %d | `%s` |\n",
			e.Seq,
			e.Height,
			e.Action,
			e.VaultID,
			e.EpochVersion,
			shortAddr(e.Actor),
			e.AmountUgnot,
			shortDigest(e.Digest),
		))
		count++
		return count >= limit
	})
	return sb.String()
}

func renderSafety() string {
	var sb strings.Builder
	sb.WriteString("# SplitVault — Safety & Zero-Dust Conservation Invariants\n\n")
	sb.WriteString("1. **3-Tier Atomic Waterfall:** Each `DepositRevenue` atomically fills Tier 1 Priority Recoupment up to `RecoupTargetUgnot`, routes excess into Tier 2 (`10,000` BPS split across `1..12` stakeholders) up to `EpochCapUgnot`, and overflows surplus into Tier 3 `DaoReserve`.\n")
	sb.WriteString("2. **Zero-Dust Integer Math (`safeMulDivInt64`):** Floor shares are computed overflow-safely as `(amount/10000)*bps + ((amount%10000)*bps)/10000`. The exact integer remainder `tier2Amt - sum(floors)` is routed deterministically to `Stakeholders[ResidualIndex]` so strictly `0 ugnot` dust is ever lost — even on 1-ugnot or prime-number deposits.\n")
	sb.WriteString("3. **Non-Retroactive Epoch Rotation (`RotateSplitConfig`):** Updating stakeholder weights or epoch caps increments `EpochVersion++` for future deposits only; previously accrued `claimableByKey` balances are immutable.\n")
	sb.WriteString("4. **Strict Ledger Conservation & CEI Pull Withdrawals:** `TotalClaimable + TotalWithdrawn == TotalDeposited` is asserted on-chain after every vault and global mutation. `WithdrawShare` zeroes claimable state before `banker.SendCoins`.\n")
	sb.WriteString("5. **EOA Direct-Call Boundary & Hash-Chained Receipts:** Every mutating entry point enforces `cur.Previous().IsUserCall()` to block CodeRealm MITM relays, and every deposit appends a SHA-256 hash-chained `DepositReceipt`.\n\n")
	sb.WriteString("[Back to Dashboard](:)\n")
	return sb.String()
}

func shortDigest(d string) string {
	if len(d) <= 16 {
		return d
	}
	return d[:10] + "..." + d[len(d)-6:]
}

func shortAddr(a address) string {
	s := a.String()
	if len(s) <= 14 {
		return s
	}
	return s[:8] + "..." + s[len(s)-4:]
}
