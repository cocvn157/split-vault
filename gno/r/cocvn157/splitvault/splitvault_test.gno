package splitvault

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
)

const (
	adminAddr     = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	recoupAddr    = address("g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj")
	daoAddr       = address("g10p5yt46ypn5wey48zqevauwjlyaghh5vtdz7yg")
	creatorAAddr = address("g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec")
	creatorBAddr = address("g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4")
	creatorCAddr = address("g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm")
	member4Addr  = address("g19su5v5mqd4ag099p46au340zal7qj93rqnn9he")
	member5Addr  = address("g1290xk7y9j206ewwx60swm7s8zssjuw6gnqcu6z")
	member6Addr  = address("g1w6pep8d2klzdrhhtlqz3y8ev89r9xcrdpwcmz6")
	member7Addr  = address("g1nw5ttsk0mn5lvqcsr54rw3z3te4h3pvjw5qf0q")
	member8Addr  = address("g1crxa4el5qy8pk2p4gf84c6tkswgfm24hpmuc9m")
	member9Addr  = address("g1uhe07rqeyce5qn26va6grr5m4z6u9n7uva4hgk")
	member10Addr = address("g1pgtjgvf7fdvx2unl3jv6dv7qehdw0aqpkg6cfe")
	member11Addr = address("g19u7yj4nrwp7c49aykxlvhk897tlscxfxft4cgt")
)

func realmAddr() address {
	return chain.PackageAddress("gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/splitvault")
}

func resetForTest() {
	vaultsByID = avl.NewTree()
	claimableByKey = avl.NewTree()
	withdrawnByKey = avl.NewTree()
	auditsBySeq = avl.NewTree()
	nextVaultSeq = seqid.ID(0)
	nextReceiptSeq = seqid.ID(0)
	nextAuditSeq = seqid.ID(0)
	latestAuditDigest = genesisDigest
	totalDepositedUgnot = 0
	totalClaimableUgnot = 0
	totalWithdrawnUgnot = 0
	totalTier1Ugnot = 0
	totalTier2Ugnot = 0
	totalTier3Ugnot = 0
	totalDustAssignedUgnot = 0
	totalReceiptCount = 0
}

func assertPanics(t *testing.T, label string, fn func()) {
	t.Helper()
	if rec := revive(fn); rec == nil {
		t.Fatalf("expected panic for %s, but succeeded", label)
	}
}

func fundSend(addr address, ugnot int64) {
	testing.SetOriginCaller(addr)
	if ugnot > 0 {
		coins := chain.NewCoins(chain.NewCoin("ugnot", ugnot))
		testing.SetOriginSend(coins)
		testing.IssueCoins(realmAddr(), coins)
	} else {
		testing.SetOriginSend(chain.Coins{})
	}
}

func TestThreeTierWaterfallRecoupBoundaryOverflowAndWithdraw(cur realm, t *testing.T) {
	resetForTest()

	// Configure 3-tier waterfall:
	// Tier 1: Recoup 500,000 ugnot to recoupAddr
	// Tier 2: 3333 / 3333 / 3334 BPS across creatorA / creatorB / creatorC (residualIndex = 0)
	// Tier 3: EpochCap = 1,200,000 ugnot -> surplus flows to daoAddr
	spec := creatorAAddr.String() + ":Core Dev:3333," +
		creatorBAddr.String() + ":Design Guild:3333," +
		creatorCAddr.String() + ":Security Pool:3334"

	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	vaultID := CreateWaterfall(
		cross(cur),
		"Protocol Grants Revenue Waterfall",
		recoupAddr.String(),
		500000,
		spec,
		0,
		1200000,
		daoAddr.String(),
	)

	// Deposit #1: 300,000 ugnot -> 100% goes to Tier 1 Recoupment (remaining recoup = 200,000)
	testing.SetRealm(testing.NewUserRealm(creatorCAddr))
	fundSend(creatorCAddr, 300000)
	d1 := DepositRevenue(cross(cur), vaultID, "Q1 Marketplace Fees")
	if len(d1) != 64 {
		t.Fatalf("expected 64-char SHA-256 receipt digest, got %s", d1)
	}

	v := mustGetVault(vaultID)
	if v.RecoupedUgnot != 300000 || v.TotalTier1Ugnot != 300000 || v.TotalTier2Ugnot != 0 || v.TotalTier3Ugnot != 0 {
		t.Fatalf("unexpected state after deposit #1: recoup=%d t1=%d t2=%d t3=%d", v.RecoupedUgnot, v.TotalTier1Ugnot, v.TotalTier2Ugnot, v.TotalTier3Ugnot)
	}
	if got := GetClaimable(vaultID, recoupAddr.String()); got != 300000 {
		t.Fatalf("expected recoup claimable 300000, got %d", got)
	}

	// Deposit #2: 1,200,003 ugnot -> crosses Tier 1 boundary cleanly inside one atomic deposit!
	// Tier 1 absorbs exact remaining 200,000 (RecoupedUgnot == 500,000).
	// Remaining 1,000,003 ugnot goes to Tier 2 (under 1,200,000 epoch cap):
	//   3333 bps -> floor(333300.9999) = 333300 + 2 dust (residualIndex=0) = 333302
	//   3333 bps -> 333300
	//   3334 bps -> floor(333401.0002) = 333401
	//   Sum = 333302 + 333300 + 333401 = 1000003 (0 ugnot dust lost!)
	testing.SetRealm(testing.NewUserRealm(creatorCAddr))
	fundSend(creatorCAddr, 1200003)
	d2 := DepositRevenue(cross(cur), vaultID, "Prime Boundary Settlement")
	if d2 == d1 || v.Receipts[1].PrevDigest != d1 {
		t.Fatalf("receipt hash-chain broken: d1=%s prev=%s d2=%s", d1, v.Receipts[1].PrevDigest, d2)
	}

	if v.RecoupedUgnot != 500000 || v.TotalTier1Ugnot != 500000 || v.TotalTier2Ugnot != 1000003 || v.TotalTier3Ugnot != 0 {
		t.Fatalf("unexpected tier totals after deposit #2: t1=%d t2=%d t3=%d", v.TotalTier1Ugnot, v.TotalTier2Ugnot, v.TotalTier3Ugnot)
	}
	if v.Receipts[1].ResidualDustUgnot != 2 {
		t.Fatalf("expected residual dust 2 ugnot, got %d", v.Receipts[1].ResidualDustUgnot)
	}
	if got := GetClaimable(vaultID, recoupAddr.String()); got != 500000 {
		t.Fatalf("expected recoup claimable 500000, got %d", got)
	}
	if got := GetClaimable(vaultID, creatorAAddr.String()); got != 333302 {
		t.Fatalf("expected creatorA claimable 333302, got %d", got)
	}
	if got := GetClaimable(vaultID, creatorBAddr.String()); got != 333300 {
		t.Fatalf("expected creatorB claimable 333300, got %d", got)
	}
	if got := GetClaimable(vaultID, creatorCAddr.String()); got != 333401 {
		t.Fatalf("expected creatorC claimable 333401, got %d", got)
	}

	// Deposit #3: 500,000 ugnot -> crosses Tier 2 -> Tier 3 DAO Reserve Cap!
	// Cap remaining in Tier 2 = 1,200,000 - 1,000,003 = 199,997 ugnot.
	// Surplus 300,003 ugnot overflows directly to Tier 3 DaoReserve!
	// Tier 2 split of 199,997 across 3333/3333/3334:
	//   A: floor(199997 * 3333 / 10000) = 66659
	//   B: 66659
	//   C: floor(199997 * 3334 / 10000) = 66678
	//   Sum floors = 199996 -> remainder = 1 -> assigned to residual sink A -> A gets 66660
	testing.SetRealm(testing.NewUserRealm(creatorCAddr))
	fundSend(creatorCAddr, 500000)
	DepositRevenue(cross(cur), vaultID, "Overflow Into DAO Reserve")

	if v.CurrentEpoch.EpochDistributedTier2 != 1200000 || v.TotalTier3Ugnot != 300003 {
		t.Fatalf("expected tier2 cap filled (1200000) and tier3=300003, got t2=%d t3=%d", v.CurrentEpoch.EpochDistributedTier2, v.TotalTier3Ugnot)
	}
	if got := GetClaimable(vaultID, daoAddr.String()); got != 300003 {
		t.Fatalf("expected daoReserve claimable 300003, got %d", got)
	}
	if got := GetClaimable(vaultID, creatorAAddr.String()); got != 333302+66660 {
		t.Fatalf("expected creatorA claimable 399962, got %d", got)
	}
	if got := GetClaimable(vaultID, creatorBAddr.String()); got != 333300+66659 {
		t.Fatalf("expected creatorB claimable 399959, got %d", got)
	}
	if got := GetClaimable(vaultID, creatorCAddr.String()); got != 333401+66678 {
		t.Fatalf("expected creatorC claimable 400079, got %d", got)
	}

	// Pull WithdrawShare + exact banker balance delta + double-withdraw panic
	beforeA := banker.NewReadonlyBanker().GetCoin(creatorAAddr, "ugnot")
	testing.SetRealm(testing.NewUserRealm(creatorAAddr))
	fundSend(creatorAAddr, 0)
	paidA := WithdrawShare(cross(cur), vaultID)
	if paidA != 399962 {
		t.Fatalf("expected WithdrawShare 399962, got %d", paidA)
	}
	afterA := banker.NewReadonlyBanker().GetCoin(creatorAAddr, "ugnot")
	if afterA-beforeA != 399962 {
		t.Fatalf("expected banker balance delta +399962, got %d", afterA-beforeA)
	}
	if GetClaimable(vaultID, creatorAAddr.String()) != 0 || GetWithdrawn(vaultID, creatorAAddr.String()) != 399962 {
		t.Fatalf("unexpected creatorA ledger after withdraw")
	}

	// Double-withdraw immediately panics
	testing.SetRealm(testing.NewUserRealm(creatorAAddr))
	fundSend(creatorAAddr, 0)
	assertPanics(t, "double WithdrawShare", func() {
		WithdrawShare(cross(cur), vaultID)
	})

	// Conservation invariant holds across vault and global ledger
	// Total deposited = 300000 + 1200003 + 500000 = 2000003
	if v.TotalDepositedUgnot != 2000003 || v.TotalWithdrawnUgnot != 399962 || v.TotalClaimableUgnot != 1600041 {
		t.Fatalf("unexpected conservation state: dep=%d wd=%d cl=%d", v.TotalDepositedUgnot, v.TotalWithdrawnUgnot, v.TotalClaimableUgnot)
	}
	assertVaultConservation(v)
	assertGlobalConservation()

	// Render & JSON outputs
	homeMd := Render("")
	if !strings.Contains(homeMd, "SplitVault") || !strings.Contains(homeMd, "TIER_3_OVERFLOW") {
		t.Fatalf("Render('') missing expected content: %s", homeMd)
	}
	vaultMd := Render("vault/1")
	if !strings.Contains(vaultMd, "RESIDUAL_SINK") || !strings.Contains(vaultMd, "2000003 ugnot") {
		t.Fatalf("Render('vault/1') missing expected content")
	}
	if !strings.Contains(Render("audit"), "SHARE_WITHDRAWN") {
		t.Fatalf("Render('audit') missing SHARE_WITHDRAWN")
	}
	if !strings.Contains(Render("safety"), "safeMulDivInt64") {
		t.Fatalf("Render('safety') missing safeMulDivInt64")
	}
	if !strings.Contains(Render("vault/999"), "404") {
		t.Fatalf("Render('vault/999') expected 404")
	}
	vJSON := GetVaultJSON(vaultID)
	if !strings.Contains(vJSON, `"conserved":true`) || !strings.Contains(vJSON, `"totalDustAssignedUgnot":3`) {
		t.Fatalf("unexpected GetVaultJSON: %s", vJSON)
	}
	sJSON := GetStatsJSON()
	if !strings.Contains(sJSON, `"vaultCount":1`) || !strings.Contains(sJSON, `"conserved":true`) {
		t.Fatalf("unexpected GetStatsJSON: %s", sJSON)
	}
}

func TestOneUgnotZeroDustAndEpochRotationNonRetroactivity(cur realm, t *testing.T) {
	resetForTest()

	// No Tier 1 recoupment, no Tier 3 cap -> pure Tier 2 zero-dust test
	spec1 := creatorAAddr.String() + ":Alpha:3333," +
		creatorBAddr.String() + ":Beta:3333," +
		creatorCAddr.String() + ":Gamma:3334"

	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	vaultID := CreateWaterfall(cross(cur), "Zero-Dust Micro-Royalty Pool", "", 0, spec1, 2, 0, "")

	// 1-ugnot deposit across 3333/3333/3334 -> floor shares are 0/0/0, residualIndex=2 (creatorC) gets 1 ugnot
	testing.SetRealm(testing.NewUserRealm(recoupAddr))
	fundSend(recoupAddr, 1)
	DepositRevenue(cross(cur), vaultID, "1-ugnot dust probe")

	if GetClaimable(vaultID, creatorAAddr.String()) != 0 ||
		GetClaimable(vaultID, creatorBAddr.String()) != 0 ||
		GetClaimable(vaultID, creatorCAddr.String()) != 1 {
		t.Fatalf("1-ugnot zero-dust routing failed")
	}

	// Prime 1,000,003 ugnot deposit -> 333300 / 333300 / 333401 + 2 dust to creatorC (333403)
	testing.SetRealm(testing.NewUserRealm(recoupAddr))
	fundSend(recoupAddr, 1000003)
	DepositRevenue(cross(cur), vaultID, "Prime deposit epoch 1")

	if GetClaimable(vaultID, creatorAAddr.String()) != 333300 ||
		GetClaimable(vaultID, creatorBAddr.String()) != 333300 ||
		GetClaimable(vaultID, creatorCAddr.String()) != 333404 {
		t.Fatalf("prime deposit epoch 1 balances mismatch: A=%d B=%d C=%d",
			GetClaimable(vaultID, creatorAAddr.String()),
			GetClaimable(vaultID, creatorBAddr.String()),
			GetClaimable(vaultID, creatorCAddr.String()),
		)
	}

	// Non-admin cannot rotate split config
	spec2 := creatorAAddr.String() + ":Alpha:7000," + recoupAddr.String() + ":Ops:3000"
	testing.SetRealm(testing.NewUserRealm(creatorBAddr))
	fundSend(creatorBAddr, 0)
	assertPanics(t, "non-admin RotateSplitConfig", func() {
		RotateSplitConfig(cross(cur), vaultID, spec2, 0, 100000, daoAddr.String())
	})

	// Admin rotates to Epoch v2, removing creatorB & creatorC and adding recoupAddr + 100,000 cap
	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	ver := RotateSplitConfig(cross(cur), vaultID, spec2, 0, 100000, daoAddr.String())
	if ver != 2 {
		t.Fatalf("expected epoch version 2, got %d", ver)
	}

	// Non-retroactivity guarantee: creatorB and creatorC KEEP 100% of Epoch v1 balances!
	if GetClaimable(vaultID, creatorBAddr.String()) != 333300 || GetClaimable(vaultID, creatorCAddr.String()) != 333404 {
		t.Fatalf("epoch rotation mutated prior claimable balances")
	}

	// New deposit of 150,000 in Epoch v2: 100,000 split 70/30 (70000 A / 30000 recoup), 50,000 -> DAO Reserve!
	testing.SetRealm(testing.NewUserRealm(creatorCAddr))
	fundSend(creatorCAddr, 150000)
	DepositRevenue(cross(cur), vaultID, "Epoch 2 deposit with cap")

	if GetClaimable(vaultID, creatorAAddr.String()) != 333300+70000 ||
		GetClaimable(vaultID, recoupAddr.String()) != 30000 ||
		GetClaimable(vaultID, daoAddr.String()) != 50000 ||
		GetClaimable(vaultID, creatorBAddr.String()) != 333300 ||
		GetClaimable(vaultID, creatorCAddr.String()) != 333404 {
		t.Fatalf("epoch 2 balances mismatch")
	}

	// Removed stakeholder creatorB can still withdraw 100% of Epoch v1 accrued balance
	testing.SetRealm(testing.NewUserRealm(creatorBAddr))
	fundSend(creatorBAddr, 0)
	paidB := WithdrawShare(cross(cur), vaultID)
	if paidB != 333300 {
		t.Fatalf("expected removed stakeholder creatorB withdraw 333300, got %d", paidB)
	}

	v := mustGetVault(vaultID)
	assertVaultConservation(v)
	assertGlobalConservation()
}

func TestValidationGuardsAndCodeRealmMitmProtection(cur realm, t *testing.T) {
	resetForTest()

	// BPS != 10000 panics
	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	assertPanics(t, "BPS sum != 10000", func() {
		CreateWaterfall(cross(cur), "Invalid BPS", "", 0, creatorAAddr.String()+":5000,"+creatorBAddr.String()+":4999", 0, 0, "")
	})

	// Duplicate stakeholder panics
	assertPanics(t, "duplicate stakeholder", func() {
		CreateWaterfall(cross(cur), "Duplicate Addr", "", 0, creatorAAddr.String()+":5000,"+creatorAAddr.String()+":5000", 0, 0, "")
	})

	// Residual index out of bounds panics
	assertPanics(t, "residual index out of bounds", func() {
		CreateWaterfall(cross(cur), "Bad Residual", "", 0, creatorAAddr.String()+":10000", 1, 0, "")
	})

	// Missing RecoupPayee when recoupTarget > 0 panics
	assertPanics(t, "missing recoup payee", func() {
		CreateWaterfall(cross(cur), "Missing Recoup", "", 100000, creatorAAddr.String()+":10000", 0, 0, "")
	})

	// Missing DaoReserve when epochCap > 0 panics
	assertPanics(t, "missing dao reserve", func() {
		CreateWaterfall(cross(cur), "Missing DAO", "", 0, creatorAAddr.String()+":10000", 0, 100000, "")
	})

	// Create valid vault
	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	vid := CreateWaterfall(cross(cur), "Guard Verification Vault", "", 0, creatorAAddr.String()+":10000", 0, 0, "")

	// Zero-ugnot DepositRevenue panics
	testing.SetRealm(testing.NewUserRealm(creatorBAddr))
	fundSend(creatorBAddr, 0)
	assertPanics(t, "zero deposit", func() {
		DepositRevenue(cross(cur), vid, "zero")
	})

	// Fund vault legitimately
	testing.SetRealm(testing.NewUserRealm(creatorBAddr))
	fundSend(creatorBAddr, 50000)
	DepositRevenue(cross(cur), vid, "valid deposit")

	// CodeRealm MITM guard blocks all mutating calls
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/evil/mitm"))
	testing.SetOriginSend(chain.Coins{})
	assertPanics(t, "CodeRealm CreateWaterfall", func() {
		CreateWaterfall(cross(cur), "MITM Vault", "", 0, creatorAAddr.String()+":10000", 0, 0, "")
	})
	assertPanics(t, "CodeRealm WithdrawShare", func() {
		WithdrawShare(cross(cur), vid)
	})
	assertPanics(t, "CodeRealm RotateSplitConfig", func() {
		RotateSplitConfig(cross(cur), vid, creatorBAddr.String()+":10000", 0, 0, "")
	})
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1000)))
	assertPanics(t, "CodeRealm DepositRevenue", func() {
		DepositRevenue(cross(cur), vid, "mitm deposit")
	})
}

func TestSingleDepositCrossesAllThreeTiersAndMaxStakeholders(cur realm, t *testing.T) {
	resetForTest()

	// 12 stakeholders (max allowed): 11 x 833 BPS + 1 x 837 BPS = 10000 BPS
	addrs12 := []address{
		creatorAAddr, creatorBAddr, creatorCAddr, member4Addr,
		member5Addr, member6Addr, member7Addr, member8Addr,
		member9Addr, member10Addr, member11Addr, adminAddr,
	}
	labels := []string{"S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12"}
	var sb strings.Builder
	for i := 0; i < 12; i++ {
		if i > 0 {
			sb.WriteString(",")
		}
		bps := "833"
		if i == 11 {
			bps = "837"
		}
		sb.WriteString(addrs12[i].String() + ":" + labels[i] + ":" + bps)
	}
	spec12 := sb.String()

	// 13 stakeholders must panic
	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	assertPanics(t, "13 stakeholders exceeds max 12", func() {
		spec13 := creatorAAddr.String() + ":500," +
			creatorBAddr.String() + ":500," +
			creatorCAddr.String() + ":500," +
			member4Addr.String() + ":500," +
			member5Addr.String() + ":500," +
			member6Addr.String() + ":500," +
			member7Addr.String() + ":500," +
			member8Addr.String() + ":500," +
			member9Addr.String() + ":500," +
			member10Addr.String() + ":500," +
			member11Addr.String() + ":500," +
			adminAddr.String() + ":500," +
			recoupAddr.String() + ":4000"
		CreateWaterfall(cross(cur), "Too Many Stakeholders", "", 0, spec13, 0, 0, "")
	})

	// Create 12-stakeholder waterfall with Tier 1 = 100,000, Tier 2 Epoch Cap = 250,007 (prime!), Tier 3 -> daoAddr
	testing.SetRealm(testing.NewUserRealm(adminAddr))
	fundSend(adminAddr, 0)
	vid := CreateWaterfall(cross(cur), "12-Guild Triple-Tier Split", recoupAddr.String(), 100000, spec12, 5, 250007, daoAddr.String())

	// Single deposit of 500,007 ugnot crosses ALL THREE tiers atomically:
	//   Tier 1: 100,000 -> recoupAddr
	//   Tier 2: 250,007 -> split across 12 stakeholders with exact dust routed to index 5 (member6Addr)
	//   Tier 3: 150,000 -> daoAddr
	testing.SetRealm(testing.NewUserRealm(creatorAAddr))
	fundSend(creatorAAddr, 500007)
	DepositRevenue(cross(cur), vid, "Atomic triple-tier sweep")

	v := mustGetVault(vid)
	if v.TotalTier1Ugnot != 100000 || v.TotalTier2Ugnot != 250007 || v.TotalTier3Ugnot != 150000 {
		t.Fatalf("triple-tier sweep mismatch: t1=%d t2=%d t3=%d", v.TotalTier1Ugnot, v.TotalTier2Ugnot, v.TotalTier3Ugnot)
	}
	if GetClaimable(vid, recoupAddr.String()) != 100000 || GetClaimable(vid, daoAddr.String()) != 150000 {
		t.Fatalf("recoup/dao balances mismatch")
	}

	var sumTier2 int64
	for i := 0; i < 12; i++ {
		sumTier2 += GetClaimable(vid, addrs12[i].String())
	}
	if sumTier2 != 250007 {
		t.Fatalf("expected 12-way zero-dust sum 250007, got %d", sumTier2)
	}
	if v.TotalDustAssignedUgnot <= 0 {
		t.Fatalf("expected positive dust assigned on prime 250007 12-way split, got %d", v.TotalDustAssignedUgnot)
	}
	assertVaultConservation(v)
	assertGlobalConservation()
}
