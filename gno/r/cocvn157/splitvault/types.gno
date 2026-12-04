package splitvault

import (
	"strconv"
	"strings"
)

const (
	DenomUgnot      = "ugnot"
	BpsDenominator  = int64(10000)
	MinStakeholders = 1
	MaxStakeholders = 12
	MaxTitleLen     = 96
	MaxLabelLen     = 40
	MaxMemoLen      = 160
	MaxInt64  int64 = 1<<63 - 1
)

type Stakeholder struct {
	Address        address
	Label          string
	Bps            int64
	IsResidualSink bool
}

type EpochConfig struct {
	Version               uint64
	EffectiveHeight       int64
	ResidualIndex         int
	EpochCapUgnot         int64
	EpochDistributedTier2 int64
	Stakeholders          []Stakeholder
}

type DepositReceipt struct {
	Seq                uint64
	VaultID            uint64
	EpochVersion       uint64
	Height             int64
	Depositor          address
	GrossUgnot         int64
	Tier1RecoupUgnot   int64
	Tier2RoyaltyUgnot  int64
	Tier3OverflowUgnot int64
	ResidualDustUgnot  int64
	Memo               string
	PrevDigest         string
	Digest             string
}

type WaterfallVault struct {
	ID                     uint64
	Title                  string
	Admin                  address
	RecoupPayee            address
	RecoupTargetUgnot      int64
	RecoupedUgnot          int64
	DaoReserve             address
	EpochVersion           uint64
	CurrentEpoch           *EpochConfig
	EpochHistory           []*EpochConfig
	CreatedAtBlk           int64
	TotalDepositedUgnot    int64
	TotalClaimableUgnot    int64
	TotalWithdrawnUgnot    int64
	TotalTier1Ugnot        int64
	TotalTier2Ugnot        int64
	TotalTier3Ugnot        int64
	TotalDustAssignedUgnot int64
	DepositCount           int
	ParticipantAddrs       []address
	Receipts               []*DepositReceipt
	LatestReceiptDigest    string
}

type AuditEntry struct {
	Seq          uint64
	Height       int64
	Action       string
	VaultID      uint64
	EpochVersion uint64
	Actor        address
	AmountUgnot  int64
	Note         string
	PrevDigest   string
	Digest       string
}

type VaultStats struct {
	ChainID                string
	BlockHeight            int64
	VaultCount             int
	ReceiptCount           int
	AuditCount             int
	TotalDepositedUgnot    int64
	TotalClaimableUgnot    int64
	TotalWithdrawnUgnot    int64
	TotalTier1Ugnot        int64
	TotalTier2Ugnot        int64
	TotalTier3Ugnot        int64
	TotalDustAssignedUgnot int64
	LatestAuditDigest      string
}

func (v *WaterfallVault) activeTierLabel() string {
	if v.RecoupedUgnot < v.RecoupTargetUgnot {
		return "TIER_1_RECOUP"
	}
	if v.CurrentEpoch.EpochCapUgnot > 0 && v.CurrentEpoch.EpochDistributedTier2 >= v.CurrentEpoch.EpochCapUgnot {
		return "TIER_3_OVERFLOW"
	}
	return "TIER_2_ROYALTY"
}

func padUint64Key(id uint64) string {
	raw := strconv.FormatUint(id, 10)
	if len(raw) >= 20 {
		return raw
	}
	zeros := "00000000000000000000"
	return zeros[:20-len(raw)] + raw
}

func ledgerKey(vaultID uint64, addr address) string {
	return padUint64Key(vaultID) + ":" + addr.String()
}

func safeAddInt64(a, b int64) int64 {
	if a < 0 || b < 0 {
		panic("negative ugnot amount not permitted")
	}
	if a > MaxInt64-b {
		panic("int64 overflow in ugnot accounting")
	}
	return a + b
}

func safeSubInt64(a, b int64) int64 {
	if b < 0 || a < b {
		panic("int64 underflow in ugnot accounting")
	}
	return a - b
}

// safeMulDivInt64 computes floor((amount * num) / denom) without int64 overflow.
func safeMulDivInt64(amount, num, denom int64) int64 {
	require(amount >= 0 && num >= 0 && denom > 0, "invalid mulDiv inputs")
	if amount == 0 || num == 0 {
		return 0
	}
	q := amount / denom
	r := amount % denom
	if q > MaxInt64/num {
		panic("int64 overflow in mulDiv quotient")
	}
	if r > MaxInt64/num {
		panic("int64 overflow in mulDiv remainder")
	}
	return safeAddInt64(q*num, (r*num)/denom)
}

func jsonEscape(s string) string {
	var sb strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch c {
		case '"':
			sb.WriteString(`\"`)
		case '\\':
			sb.WriteString(`\\`)
		case '\n':
			sb.WriteString(`\n`)
		case '\r':
			sb.WriteString(`\r`)
		case '\t':
			sb.WriteString(`\t`)
		default:
			if c < 0x20 {
				sb.WriteString(" ")
			} else {
				sb.WriteByte(c)
			}
		}
	}
	return sb.String()
}

func require(cond bool, msg string) {
	if !cond {
		panic(msg)
	}
}
