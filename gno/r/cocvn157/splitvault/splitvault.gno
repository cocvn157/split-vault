package splitvault

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
	"gno.land/p/nt/ufmt/v0"
)

const genesisDigest = "0000000000000000000000000000000000000000000000000000000000000000"

var (
	vaultsByID             *avl.Tree // padUint64Key(vaultID) -> *WaterfallVault
	claimableByKey         *avl.Tree // ledgerKey(vaultID, addr) -> int64
	withdrawnByKey         *avl.Tree // ledgerKey(vaultID, addr) -> int64
	auditsBySeq            *avl.Tree // padUint64Key(seq) -> *AuditEntry
	nextVaultSeq           seqid.ID
	nextReceiptSeq         seqid.ID
	nextAuditSeq           seqid.ID
	latestAuditDigest      string
	totalDepositedUgnot    int64
	totalClaimableUgnot    int64
	totalWithdrawnUgnot    int64
	totalTier1Ugnot        int64
	totalTier2Ugnot        int64
	totalTier3Ugnot        int64
	totalDustAssignedUgnot int64
	totalReceiptCount      int
)

func init() {
	vaultsByID = avl.NewTree()
	claimableByKey = avl.NewTree()
	withdrawnByKey = avl.NewTree()
	auditsBySeq = avl.NewTree()
	latestAuditDigest = genesisDigest
}

// CreateWaterfall deploys a new 3-tier programmable treasury waterfall vault.
//   - Tier 1 (Priority Recoupment / Ops Cap): 100% of deposits flow to recoupPayee until recoupTargetUgnot is met.
//   - Tier 2 (Zero-Dust 10,000 BPS Split): Excess splits across 1..12 stakeholders summing strictly to 10000 BPS,
//     with deterministic remainder assignment to stakeholders[residualIndex] (0 ugnot dust lost).
//   - Tier 3 (DAO Reserve Cap & Overflow): Optional per-epoch cap routing surplus above epochCapUgnot to daoReserve.
//
// stakeholdersSpec accepts comma-separated "addr:bps" or "addr:label:bps" entries.
func CreateWaterfall(
	cur realm,
	title string,
	recoupPayeeStr string,
	recoupTargetUgnot int64,
	stakeholdersSpec string,
	residualIndex int,
	epochCapUgnot int64,
	daoReserveStr string,
) uint64 {
	require(cur.Previous().IsUserCall(), "CreateWaterfall must be called directly by an EOA (maketx call)")
	admin := cur.Previous().Address()
	require(admin.IsValid(), "invalid admin address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "CreateWaterfall does not accept attached ugnot; use DepositRevenue")

	cleanTitle := strings.TrimSpace(title)
	require(len(cleanTitle) >= 3 && len(cleanTitle) <= MaxTitleLen, "title must be 3..96 chars")

	require(recoupTargetUgnot >= 0, "recoupTargetUgnot cannot be negative")
	var recoupPayee address
	trimmedRecoup := strings.TrimSpace(recoupPayeeStr)
	if recoupTargetUgnot > 0 {
		recoupPayee = address(trimmedRecoup)
		require(recoupPayee.IsValid(), "valid recoupPayee address required when recoupTargetUgnot > 0")
	} else if trimmedRecoup != "" {
		recoupPayee = address(trimmedRecoup)
		require(recoupPayee.IsValid(), "invalid optional recoupPayee address")
	}

	require(epochCapUgnot >= 0, "epochCapUgnot cannot be negative")
	var daoReserve address
	trimmedDao := strings.TrimSpace(daoReserveStr)
	if epochCapUgnot > 0 {
		daoReserve = address(trimmedDao)
		require(daoReserve.IsValid(), "valid daoReserve address required when epochCapUgnot > 0")
	} else if trimmedDao != "" {
		daoReserve = address(trimmedDao)
		require(daoReserve.IsValid(), "invalid optional daoReserve address")
	}

	stakeholders := parseStakeholders(stakeholdersSpec, residualIndex)
	curHeight := runtime.ChainHeight()
	vaultID := uint64(nextVaultSeq.Next())

	epoch1 := &EpochConfig{
		Version:               1,
		EffectiveHeight:       curHeight,
		ResidualIndex:         residualIndex,
		EpochCapUgnot:         epochCapUgnot,
		EpochDistributedTier2: 0,
		Stakeholders:          stakeholders,
	}

	v := &WaterfallVault{
		ID:                  vaultID,
		Title:               cleanTitle,
		Admin:               admin,
		RecoupPayee:         recoupPayee,
		RecoupTargetUgnot:   recoupTargetUgnot,
		RecoupedUgnot:       0,
		DaoReserve:          daoReserve,
		EpochVersion:        1,
		CurrentEpoch:        epoch1,
		EpochHistory:        []*EpochConfig{epoch1},
		CreatedAtBlk:        curHeight,
		ParticipantAddrs:    make([]address, 0, len(stakeholders)+2),
		Receipts:            make([]*DepositReceipt, 0),
		LatestReceiptDigest: genesisDigest,
	}

	if recoupPayee.IsValid() {
		ensureParticipant(v, recoupPayee)
	}
	for i := 0; i < len(stakeholders); i++ {
		ensureParticipant(v, stakeholders[i].Address)
	}
	if daoReserve.IsValid() {
		ensureParticipant(v, daoReserve)
	}

	assertVaultConservation(v)
	vaultsByID.Set(padUint64Key(vaultID), v)

	appendAudit(
		"WATERFALL_CREATED",
		vaultID,
		1,
		admin,
		0,
		ufmt.Sprintf("recoup=%d stakeholders=%d residual=%d cap=%d", recoupTargetUgnot, len(stakeholders), residualIndex, epochCapUgnot),
	)

	chain.Emit(
		"WaterfallCreated",
		"vault_id", strconv.FormatUint(vaultID, 10),
		"admin", admin.String(),
		"recoup_target_ugnot", strconv.FormatInt(recoupTargetUgnot, 10),
		"stakeholder_count", strconv.Itoa(len(stakeholders)),
		"residual_index", strconv.Itoa(residualIndex),
		"epoch_cap_ugnot", strconv.FormatInt(epochCapUgnot, 10),
	)
	return vaultID
}

// DepositRevenue atomically routes incoming OriginSend() ugnot across active waterfall tiers
// (Tier 1 Priority Recoupment -> Tier 2 Zero-Dust 10,000 BPS Split -> Tier 3 DAO Reserve Overflow)
// and appends a SHA-256 hash-chained distribution receipt.
func DepositRevenue(cur realm, vaultID uint64, memo string) string {
	require(cur.Previous().IsUserCall(), "DepositRevenue must be called directly by an EOA (maketx call)")
	depositor := cur.Previous().Address()
	require(depositor.IsValid(), "invalid depositor address")

	v := mustGetVault(vaultID)
	cleanMemo := strings.TrimSpace(memo)
	require(len(cleanMemo) <= MaxMemoLen, "memo must be <= 160 chars")

	gross := unsafe.OriginSend().AmountOf(DenomUgnot)
	require(gross > 0, "DepositRevenue requires positive attached ugnot")

	// Tier 1: Priority Recoupment / Ops Cap (100% until RecoupTargetUgnot is reached)
	var tier1Amt int64
	recoupRemaining := safeSubInt64(v.RecoupTargetUgnot, v.RecoupedUgnot)
	if recoupRemaining > 0 {
		if gross <= recoupRemaining {
			tier1Amt = gross
		} else {
			tier1Amt = recoupRemaining
		}
		v.RecoupedUgnot = safeAddInt64(v.RecoupedUgnot, tier1Amt)
		addClaimable(v, v.RecoupPayee, tier1Amt)
	}

	afterTier1 := safeSubInt64(gross, tier1Amt)

	// Tier 2 (Zero-Dust 10000 BPS Split) vs Tier 3 (Epoch Reserve Cap & DAO Overflow)
	var tier2Amt int64
	var tier3Amt int64
	var residualDust int64

	if afterTier1 > 0 {
		if v.CurrentEpoch.EpochCapUgnot > 0 {
			capRemaining := safeSubInt64(v.CurrentEpoch.EpochCapUgnot, v.CurrentEpoch.EpochDistributedTier2)
			if afterTier1 <= capRemaining {
				tier2Amt = afterTier1
			} else {
				tier2Amt = capRemaining
				tier3Amt = safeSubInt64(afterTier1, capRemaining)
			}
		} else {
			tier2Amt = afterTier1
		}
	}

	if tier2Amt > 0 {
		v.CurrentEpoch.EpochDistributedTier2 = safeAddInt64(v.CurrentEpoch.EpochDistributedTier2, tier2Amt)
		stakeholders := v.CurrentEpoch.Stakeholders
		shares := make([]int64, len(stakeholders))
		var allocated int64

		for i := 0; i < len(stakeholders); i++ {
			share := safeMulDivInt64(tier2Amt, stakeholders[i].Bps, BpsDenominator)
			shares[i] = share
			allocated = safeAddInt64(allocated, share)
		}

		// Deterministic remainder assignment to residual sink guarantees strictly 0 ugnot dust lost.
		residualDust = safeSubInt64(tier2Amt, allocated)
		if residualDust > 0 {
			rIdx := v.CurrentEpoch.ResidualIndex
			shares[rIdx] = safeAddInt64(shares[rIdx], residualDust)
		}

		var tier2Check int64
		for i := 0; i < len(stakeholders); i++ {
			if shares[i] > 0 {
				addClaimable(v, stakeholders[i].Address, shares[i])
				tier2Check = safeAddInt64(tier2Check, shares[i])
			}
		}
		require(tier2Check == tier2Amt, "zero-dust Tier 2 distribution mismatch")
	}

	if tier3Amt > 0 {
		require(v.DaoReserve.IsValid(), "daoReserve must be valid for Tier 3 overflow")
		addClaimable(v, v.DaoReserve, tier3Amt)
	}

	require(safeAddInt64(safeAddInt64(tier1Amt, tier2Amt), tier3Amt) == gross, "tier sum mismatch")

	v.TotalDepositedUgnot = safeAddInt64(v.TotalDepositedUgnot, gross)
	v.TotalTier1Ugnot = safeAddInt64(v.TotalTier1Ugnot, tier1Amt)
	v.TotalTier2Ugnot = safeAddInt64(v.TotalTier2Ugnot, tier2Amt)
	v.TotalTier3Ugnot = safeAddInt64(v.TotalTier3Ugnot, tier3Amt)
	v.TotalDustAssignedUgnot = safeAddInt64(v.TotalDustAssignedUgnot, residualDust)
	v.DepositCount++

	totalDepositedUgnot = safeAddInt64(totalDepositedUgnot, gross)
	totalTier1Ugnot = safeAddInt64(totalTier1Ugnot, tier1Amt)
	totalTier2Ugnot = safeAddInt64(totalTier2Ugnot, tier2Amt)
	totalTier3Ugnot = safeAddInt64(totalTier3Ugnot, tier3Amt)
	totalDustAssignedUgnot = safeAddInt64(totalDustAssignedUgnot, residualDust)

	assertVaultConservation(v)
	assertGlobalConservation()

	receipt := appendReceipt(v, depositor, gross, tier1Amt, tier2Amt, tier3Amt, residualDust, cleanMemo)

	appendAudit(
		"REVENUE_DEPOSITED",
		vaultID,
		v.EpochVersion,
		depositor,
		gross,
		ufmt.Sprintf("t1=%d t2=%d t3=%d dust=%d receipt=%s", tier1Amt, tier2Amt, tier3Amt, residualDust, shortDigest(receipt.Digest)),
	)

	chain.Emit(
		"RevenueDeposited",
		"vault_id", strconv.FormatUint(vaultID, 10),
		"epoch_version", strconv.FormatUint(v.EpochVersion, 10),
		"depositor", depositor.String(),
		"gross_ugnot", strconv.FormatInt(gross, 10),
		"tier1_recoup_ugnot", strconv.FormatInt(tier1Amt, 10),
		"tier2_royalty_ugnot", strconv.FormatInt(tier2Amt, 10),
		"tier3_overflow_ugnot", strconv.FormatInt(tier3Amt, 10),
		"residual_dust_ugnot", strconv.FormatInt(residualDust, 10),
		"receipt_digest", receipt.Digest,
	)
	return receipt.Digest
}

// RotateSplitConfig updates Tier 2 BPS weights, residual sink, and optional Tier 3 epoch cap
// strictly for future deposits (EpochVersion++). Already-accrued claimable balances are NEVER mutated.
func RotateSplitConfig(
	cur realm,
	vaultID uint64,
	stakeholdersSpec string,
	residualIndex int,
	newEpochCapUgnot int64,
	newDaoReserveStr string,
) uint64 {
	require(cur.Previous().IsUserCall(), "RotateSplitConfig must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "RotateSplitConfig does not accept attached ugnot")

	v := mustGetVault(vaultID)
	require(caller == v.Admin, "only vault admin can rotate split config")

	require(newEpochCapUgnot >= 0, "newEpochCapUgnot cannot be negative")
	trimmedDao := strings.TrimSpace(newDaoReserveStr)
	if trimmedDao != "" {
		nextDao := address(trimmedDao)
		require(nextDao.IsValid(), "invalid newDaoReserve address")
		v.DaoReserve = nextDao
		ensureParticipant(v, nextDao)
	}
	if newEpochCapUgnot > 0 {
		require(v.DaoReserve.IsValid(), "valid daoReserve required when newEpochCapUgnot > 0")
	}

	stakeholders := parseStakeholders(stakeholdersSpec, residualIndex)
	curHeight := runtime.ChainHeight()

	v.EpochVersion++
	nextEpoch := &EpochConfig{
		Version:               v.EpochVersion,
		EffectiveHeight:       curHeight,
		ResidualIndex:         residualIndex,
		EpochCapUgnot:         newEpochCapUgnot,
		EpochDistributedTier2: 0,
		Stakeholders:          stakeholders,
	}
	v.CurrentEpoch = nextEpoch
	v.EpochHistory = append(v.EpochHistory, nextEpoch)

	for i := 0; i < len(stakeholders); i++ {
		ensureParticipant(v, stakeholders[i].Address)
	}

	assertVaultConservation(v)
	assertGlobalConservation()

	appendAudit(
		"SPLIT_ROTATED",
		vaultID,
		v.EpochVersion,
		caller,
		0,
		ufmt.Sprintf("epoch=%d stakeholders=%d residual=%d cap=%d", v.EpochVersion, len(stakeholders), residualIndex, newEpochCapUgnot),
	)

	chain.Emit(
		"SplitConfigRotated",
		"vault_id", strconv.FormatUint(vaultID, 10),
		"epoch_version", strconv.FormatUint(v.EpochVersion, 10),
		"admin", caller.String(),
		"stakeholder_count", strconv.Itoa(len(stakeholders)),
		"residual_index", strconv.Itoa(residualIndex),
		"epoch_cap_ugnot", strconv.FormatInt(newEpochCapUgnot, 10),
	)
	return v.EpochVersion
}

// WithdrawShare transfers the caller's accrued claimable ugnot from a vault using strict
// Checks-Effects-Interactions, preserving TotalClaimable + TotalWithdrawn == TotalDeposited.
func WithdrawShare(cur realm, vaultID uint64) int64 {
	require(cur.Previous().IsUserCall(), "WithdrawShare must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid caller address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "WithdrawShare does not accept attached ugnot")

	v := mustGetVault(vaultID)
	key := ledgerKey(vaultID, caller)
	val := claimableByKey.Get(key)
	amount, ok := val.(int64)
	require(ok && amount > 0, "no claimable share remaining for caller")

	// Checks-Effects-Interactions: update accounting before external banker transfer
	claimableByKey.Set(key, int64(0))
	var prevWithdrawn int64
	if wVal := withdrawnByKey.Get(key); wVal != nil {
		prevWithdrawn = wVal.(int64)
	}
	withdrawnByKey.Set(key, safeAddInt64(prevWithdrawn, amount))

	v.TotalClaimableUgnot = safeSubInt64(v.TotalClaimableUgnot, amount)
	v.TotalWithdrawnUgnot = safeAddInt64(v.TotalWithdrawnUgnot, amount)
	totalClaimableUgnot = safeSubInt64(totalClaimableUgnot, amount)
	totalWithdrawnUgnot = safeAddInt64(totalWithdrawnUgnot, amount)

	assertVaultConservation(v)
	assertGlobalConservation()

	appendAudit("SHARE_WITHDRAWN", vaultID, v.EpochVersion, caller, amount, v.Title)

	realmAddr := cur.Address()
	banker_ := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	require(banker_.GetCoin(realmAddr, DenomUgnot) >= amount, "realm treasury deficit")
	banker_.SendCoins(realmAddr, caller, chain.NewCoins(chain.NewCoin(DenomUgnot, amount)))

	chain.Emit(
		"ShareWithdrawn",
		"vault_id", strconv.FormatUint(vaultID, 10),
		"recipient", caller.String(),
		"amount_ugnot", strconv.FormatInt(amount, 10),
	)
	return amount
}

// GetClaimable returns a participant's unclaimed ugnot balance for a vault.
func GetClaimable(vaultID uint64, addrStr string) int64 {
	addr := address(strings.TrimSpace(addrStr))
	if !addr.IsValid() {
		return 0
	}
	val := claimableByKey.Get(ledgerKey(vaultID, addr))
	amt, ok := val.(int64)
	if !ok {
		return 0
	}
	return amt
}

// GetWithdrawn returns a participant's cumulative withdrawn ugnot balance for a vault.
func GetWithdrawn(vaultID uint64, addrStr string) int64 {
	addr := address(strings.TrimSpace(addrStr))
	if !addr.IsValid() {
		return 0
	}
	val := withdrawnByKey.Get(ledgerKey(vaultID, addr))
	amt, ok := val.(int64)
	if !ok {
		return 0
	}
	return amt
}

// GetStats returns a value-type snapshot of global SplitVault treasury metrics.
func GetStats() VaultStats {
	return VaultStats{
		ChainID:                runtime.ChainID(),
		BlockHeight:            runtime.ChainHeight(),
		VaultCount:             vaultsByID.Size(),
		ReceiptCount:           totalReceiptCount,
		AuditCount:             auditsBySeq.Size(),
		TotalDepositedUgnot:    totalDepositedUgnot,
		TotalClaimableUgnot:    totalClaimableUgnot,
		TotalWithdrawnUgnot:    totalWithdrawnUgnot,
		TotalTier1Ugnot:        totalTier1Ugnot,
		TotalTier2Ugnot:        totalTier2Ugnot,
		TotalTier3Ugnot:        totalTier3Ugnot,
		TotalDustAssignedUgnot: totalDustAssignedUgnot,
		LatestAuditDigest:      latestAuditDigest,
	}
}

// GetStatsJSON returns deterministic JSON for global SplitVault metrics.
func GetStatsJSON() string {
	s := GetStats()
	conserved := safeAddInt64(s.TotalClaimableUgnot, s.TotalWithdrawnUgnot) == s.TotalDepositedUgnot
	var sb strings.Builder
	sb.WriteString("{")
	sb.WriteString(`"chainId":"` + jsonEscape(s.ChainID) + `",`)
	sb.WriteString(`"blockHeight":` + strconv.FormatInt(s.BlockHeight, 10) + ",")
	sb.WriteString(`"vaultCount":` + strconv.Itoa(s.VaultCount) + ",")
	sb.WriteString(`"receiptCount":` + strconv.Itoa(s.ReceiptCount) + ",")
	sb.WriteString(`"auditCount":` + strconv.Itoa(s.AuditCount) + ",")
	sb.WriteString(`"totalDepositedUgnot":` + strconv.FormatInt(s.TotalDepositedUgnot, 10) + ",")
	sb.WriteString(`"totalClaimableUgnot":` + strconv.FormatInt(s.TotalClaimableUgnot, 10) + ",")
	sb.WriteString(`"totalWithdrawnUgnot":` + strconv.FormatInt(s.TotalWithdrawnUgnot, 10) + ",")
	sb.WriteString(`"totalTier1Ugnot":` + strconv.FormatInt(s.TotalTier1Ugnot, 10) + ",")
	sb.WriteString(`"totalTier2Ugnot":` + strconv.FormatInt(s.TotalTier2Ugnot, 10) + ",")
	sb.WriteString(`"totalTier3Ugnot":` + strconv.FormatInt(s.TotalTier3Ugnot, 10) + ",")
	sb.WriteString(`"totalDustAssignedUgnot":` + strconv.FormatInt(s.TotalDustAssignedUgnot, 10) + ",")
	sb.WriteString(`"conserved":` + strconv.FormatBool(conserved) + ",")
	sb.WriteString(`"latestAuditDigest":"` + s.LatestAuditDigest + `"`)
	sb.WriteString("}")
	return sb.String()
}

// GetVaultJSON returns a deterministic JSON snapshot of a vault's 3-tier waterfall state,
// active epoch config, participant balances, and hash-chained receipts.
func GetVaultJSON(vaultID uint64) string {
	v := mustGetVault(vaultID)
	conserved := safeAddInt64(v.TotalClaimableUgnot, v.TotalWithdrawnUgnot) == v.TotalDepositedUgnot
	recoupStr := ""
	if v.RecoupPayee.IsValid() {
		recoupStr = v.RecoupPayee.String()
	}
	daoStr := ""
	if v.DaoReserve.IsValid() {
		daoStr = v.DaoReserve.String()
	}

	var sb strings.Builder
	sb.WriteString("{")
	sb.WriteString(`"id":` + strconv.FormatUint(v.ID, 10) + ",")
	sb.WriteString(`"title":"` + jsonEscape(v.Title) + `",`)
	sb.WriteString(`"admin":"` + v.Admin.String() + `",`)
	sb.WriteString(`"activeTier":"` + v.activeTierLabel() + `",`)
	sb.WriteString(`"recoupPayee":"` + recoupStr + `",`)
	sb.WriteString(`"recoupTargetUgnot":` + strconv.FormatInt(v.RecoupTargetUgnot, 10) + ",")
	sb.WriteString(`"recoupedUgnot":` + strconv.FormatInt(v.RecoupedUgnot, 10) + ",")
	sb.WriteString(`"daoReserve":"` + daoStr + `",`)
	sb.WriteString(`"epochVersion":` + strconv.FormatUint(v.EpochVersion, 10) + ",")
	sb.WriteString(`"epochCapUgnot":` + strconv.FormatInt(v.CurrentEpoch.EpochCapUgnot, 10) + ",")
	sb.WriteString(`"epochDistributedTier2":` + strconv.FormatInt(v.CurrentEpoch.EpochDistributedTier2, 10) + ",")
	sb.WriteString(`"residualIndex":` + strconv.Itoa(v.CurrentEpoch.ResidualIndex) + ",")
	sb.WriteString(`"createdAtBlk":` + strconv.FormatInt(v.CreatedAtBlk, 10) + ",")
	sb.WriteString(`"totalDepositedUgnot":` + strconv.FormatInt(v.TotalDepositedUgnot, 10) + ",")
	sb.WriteString(`"totalClaimableUgnot":` + strconv.FormatInt(v.TotalClaimableUgnot, 10) + ",")
	sb.WriteString(`"totalWithdrawnUgnot":` + strconv.FormatInt(v.TotalWithdrawnUgnot, 10) + ",")
	sb.WriteString(`"totalTier1Ugnot":` + strconv.FormatInt(v.TotalTier1Ugnot, 10) + ",")
	sb.WriteString(`"totalTier2Ugnot":` + strconv.FormatInt(v.TotalTier2Ugnot, 10) + ",")
	sb.WriteString(`"totalTier3Ugnot":` + strconv.FormatInt(v.TotalTier3Ugnot, 10) + ",")
	sb.WriteString(`"totalDustAssignedUgnot":` + strconv.FormatInt(v.TotalDustAssignedUgnot, 10) + ",")
	sb.WriteString(`"depositCount":` + strconv.Itoa(v.DepositCount) + ",")
	sb.WriteString(`"conserved":` + strconv.FormatBool(conserved) + ",")
	sb.WriteString(`"latestReceiptDigest":"` + v.LatestReceiptDigest + `",`)

	sb.WriteString(`"stakeholders":[`)
	for i := 0; i < len(v.CurrentEpoch.Stakeholders); i++ {
		if i > 0 {
			sb.WriteString(",")
		}
		st := v.CurrentEpoch.Stakeholders[i]
		sb.WriteString("{")
		sb.WriteString(`"address":"` + st.Address.String() + `",`)
		sb.WriteString(`"label":"` + jsonEscape(st.Label) + `",`)
		sb.WriteString(`"bps":` + strconv.FormatInt(st.Bps, 10) + ",")
		sb.WriteString(`"isResidualSink":` + strconv.FormatBool(st.IsResidualSink))
		sb.WriteString("}")
	}
	sb.WriteString(`],"participants":[`)
	for i := 0; i < len(v.ParticipantAddrs); i++ {
		if i > 0 {
			sb.WriteString(",")
		}
		addr := v.ParticipantAddrs[i]
		sb.WriteString("{")
		sb.WriteString(`"address":"` + addr.String() + `",`)
		sb.WriteString(`"claimableUgnot":` + strconv.FormatInt(GetClaimable(v.ID, addr.String()), 10) + ",")
		sb.WriteString(`"withdrawnUgnot":` + strconv.FormatInt(GetWithdrawn(v.ID, addr.String()), 10))
		sb.WriteString("}")
	}
	sb.WriteString(`],"receipts":[`)
	for i := 0; i < len(v.Receipts); i++ {
		if i > 0 {
			sb.WriteString(",")
		}
		r := v.Receipts[i]
		sb.WriteString("{")
		sb.WriteString(`"seq":` + strconv.FormatUint(r.Seq, 10) + ",")
		sb.WriteString(`"epochVersion":` + strconv.FormatUint(r.EpochVersion, 10) + ",")
		sb.WriteString(`"height":` + strconv.FormatInt(r.Height, 10) + ",")
		sb.WriteString(`"depositor":"` + r.Depositor.String() + `",`)
		sb.WriteString(`"grossUgnot":` + strconv.FormatInt(r.GrossUgnot, 10) + ",")
		sb.WriteString(`"tier1RecoupUgnot":` + strconv.FormatInt(r.Tier1RecoupUgnot, 10) + ",")
		sb.WriteString(`"tier2RoyaltyUgnot":` + strconv.FormatInt(r.Tier2RoyaltyUgnot, 10) + ",")
		sb.WriteString(`"tier3OverflowUgnot":` + strconv.FormatInt(r.Tier3OverflowUgnot, 10) + ",")
		sb.WriteString(`"residualDustUgnot":` + strconv.FormatInt(r.ResidualDustUgnot, 10) + ",")
		sb.WriteString(`"memo":"` + jsonEscape(r.Memo) + `",`)
		sb.WriteString(`"prevDigest":"` + r.PrevDigest + `",`)
		sb.WriteString(`"digest":"` + r.Digest + `"`)
		sb.WriteString("}")
	}
	sb.WriteString("]}")
	return sb.String()
}

func parseStakeholders(spec string, residualIndex int) []Stakeholder {
	entries := strings.Split(spec, ",")
	out := make([]Stakeholder, 0, len(entries))
	var bpsSum int64

	for i := 0; i < len(entries); i++ {
		trimmed := strings.TrimSpace(entries[i])
		if trimmed == "" {
			continue
		}
		parts := strings.Split(trimmed, ":")
		var addrStr string
		var label string
		var bpsStr string

		if len(parts) == 2 {
			addrStr = strings.TrimSpace(parts[0])
			bpsStr = strings.TrimSpace(parts[1])
		} else if len(parts) == 3 {
			addrStr = strings.TrimSpace(parts[0])
			label = strings.TrimSpace(parts[1])
			bpsStr = strings.TrimSpace(parts[2])
		} else {
			panic("invalid stakeholder format; expected addr:bps or addr:label:bps")
		}

		addr := address(addrStr)
		require(addr.IsValid(), "invalid stakeholder Gno address")
		for j := 0; j < len(out); j++ {
			require(out[j].Address != addr, "duplicate stakeholder address in split config")
		}

		bps, err := strconv.ParseInt(bpsStr, 10, 64)
		require(err == nil && bps >= 1 && bps <= BpsDenominator, "stakeholder bps must be integer 1..10000")

		if label == "" {
			label = shortAddr(addr)
		}
		require(len(label) <= MaxLabelLen, "stakeholder label must be <= 40 chars")

		bpsSum = safeAddInt64(bpsSum, bps)
		out = append(out, Stakeholder{
			Address:        addr,
			Label:          label,
			Bps:            bps,
			IsResidualSink: false,
		})
	}

	require(len(out) >= MinStakeholders && len(out) <= MaxStakeholders, "waterfall requires 1..12 stakeholders")
	require(bpsSum == BpsDenominator, "stakeholder bps must sum strictly to 10000")
	require(residualIndex >= 0 && residualIndex < len(out), "residualIndex out of stakeholder bounds")
	out[residualIndex].IsResidualSink = true
	return out
}

func addClaimable(v *WaterfallVault, addr address, amount int64) {
	if amount <= 0 {
		return
	}
	ensureParticipant(v, addr)
	key := ledgerKey(v.ID, addr)
	var curAmt int64
	if existing := claimableByKey.Get(key); existing != nil {
		curAmt = existing.(int64)
	}
	claimableByKey.Set(key, safeAddInt64(curAmt, amount))
	v.TotalClaimableUgnot = safeAddInt64(v.TotalClaimableUgnot, amount)
	totalClaimableUgnot = safeAddInt64(totalClaimableUgnot, amount)
}

func ensureParticipant(v *WaterfallVault, addr address) {
	for i := 0; i < len(v.ParticipantAddrs); i++ {
		if v.ParticipantAddrs[i] == addr {
			return
		}
	}
	v.ParticipantAddrs = append(v.ParticipantAddrs, addr)
}

func assertVaultConservation(v *WaterfallVault) {
	lhs := safeAddInt64(v.TotalClaimableUgnot, v.TotalWithdrawnUgnot)
	require(lhs == v.TotalDepositedUgnot, "vault ledger conservation invariant violated")
}

func assertGlobalConservation() {
	lhs := safeAddInt64(totalClaimableUgnot, totalWithdrawnUgnot)
	require(lhs == totalDepositedUgnot, "global ledger conservation invariant violated")
}

func mustGetVault(vaultID uint64) *WaterfallVault {
	v, ok := vaultsByID.Get(padUint64Key(vaultID)).(*WaterfallVault)
	require(ok && v != nil, "vault not found")
	return v
}

func appendReceipt(
	v *WaterfallVault,
	depositor address,
	gross int64,
	t1 int64,
	t2 int64,
	t3 int64,
	dust int64,
	memo string,
) *DepositReceipt {
	seq := uint64(nextReceiptSeq.Next())
	height := runtime.ChainHeight()
	prev := v.LatestReceiptDigest

	payload := ufmt.Sprintf(
		"splitvault:receipt:v1|%s|%d|%d|%d|%d|%s|%d|%d|%d|%d|%d|%s",
		prev,
		seq,
		v.ID,
		v.EpochVersion,
		height,
		depositor.String(),
		gross,
		t1,
		t2,
		t3,
		dust,
		memo,
	)
	sum := sha256.Sum256([]byte(payload))
	digest := hex.EncodeToString(sum[:])

	rec := &DepositReceipt{
		Seq:                seq,
		VaultID:            v.ID,
		EpochVersion:       v.EpochVersion,
		Height:             height,
		Depositor:          depositor,
		GrossUgnot:         gross,
		Tier1RecoupUgnot:   t1,
		Tier2RoyaltyUgnot:  t2,
		Tier3OverflowUgnot: t3,
		ResidualDustUgnot:  dust,
		Memo:               memo,
		PrevDigest:         prev,
		Digest:             digest,
	}
	v.Receipts = append(v.Receipts, rec)
	v.LatestReceiptDigest = digest
	totalReceiptCount++
	return rec
}

func appendAudit(action string, vaultID uint64, epochVer uint64, actor address, amountUgnot int64, note string) {
	seq := uint64(nextAuditSeq.Next())
	height := runtime.ChainHeight()
	prev := latestAuditDigest

	payload := ufmt.Sprintf(
		"splitvault:audit:v1|%s|%d|%d|%s|%d|%d|%s|%d|%s",
		prev,
		seq,
		height,
		action,
		vaultID,
		epochVer,
		actor.String(),
		amountUgnot,
		note,
	)
	sum := sha256.Sum256([]byte(payload))
	digest := hex.EncodeToString(sum[:])

	entry := &AuditEntry{
		Seq:          seq,
		Height:       height,
		Action:       action,
		VaultID:      vaultID,
		EpochVersion: epochVer,
		Actor:        actor,
		AmountUgnot:  amountUgnot,
		Note:         note,
		PrevDigest:   prev,
		Digest:       digest,
	}
	auditsBySeq.Set(padUint64Key(seq), entry)
	latestAuditDigest = digest
}
