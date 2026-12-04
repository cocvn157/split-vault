import React from 'react';
import {
  WaterfallVault,
  activeTierLabel,
  formatBpsPercent,
  shortAddr,
} from '../engine/splitVaultRealm';

interface WaterfallDiagramProps {
  vault: WaterfallVault;
}

const STAKEHOLDER_PALETTE = [
  '#0F4C5C',
  '#2C6E7F',
  '#5A8F9E',
  '#84ABB5',
  '#3A5A6B',
  '#6E8894',
  '#1E5F4B',
  '#4A7C6A',
  '#875810',
  '#A67B37',
  '#7A4A3A',
  '#9A3412',
];

export const WaterfallDiagram: React.FC<WaterfallDiagramProps> = ({ vault }) => {
  const tier = activeTierLabel(vault);
  const recoupPct =
    vault.recoupTargetUgnot > 0
      ? Math.min(100, Math.round((vault.recoupedUgnot / vault.recoupTargetUgnot) * 100))
      : 100;
  const epochCap = vault.currentEpoch.epochCapUgnot;
  const capPct =
    epochCap > 0
      ? Math.min(100, Math.round((vault.currentEpoch.epochDistributedTier2 / epochCap) * 100))
      : 0;

  const stakeholders = vault.currentEpoch.stakeholders;
  const barWidth = 656;
  let runningX = 32;

  return (
    <div style={{ width: '100%' }}>
      <svg
        viewBox="0 0 720 264"
        width="100%"
        role="img"
        aria-label={`Three-tier revenue waterfall diagram for ${vault.title}`}
        style={{
          display: 'block',
          background: '#FAF9F6',
          borderRadius: 12,
          border: '1px solid #E2DFD7',
        }}
      >
        {/* Vertical flow rail */}
        <line x1="20" y1="36" x2="20" y2="232" stroke="#CBC6BA" strokeWidth="2" />
        <circle cx="20" cy="40" r="5" fill={tier === 'TIER_1_RECOUP' ? '#875810' : '#1D5E48'} />
        <circle cx="20" cy="126" r="5" fill={tier === 'TIER_2_ROYALTY' ? '#0F4C5C' : '#6C7482'} />
        <circle cx="20" cy="220" r="5" fill={tier === 'TIER_3_OVERFLOW' ? '#9A3412' : '#6C7482'} />

        {/* TIER 1: Priority Recoupment */}
        <rect x="32" y="16" width="656" height="60" rx="8" fill="#FFFFFF" stroke={tier === 'TIER_1_RECOUP' ? '#875810' : '#E2DFD7'} strokeWidth={tier === 'TIER_1_RECOUP' ? '1.5' : '1'} />
        <text x="46" y="36" fontSize="12" fontWeight="600" fill="#181A1F" fontFamily="IBM Plex Sans, sans-serif">
          Tier 1 · Priority Recoupment / Ops Cap
        </text>
        <text x="674" y="36" fontSize="12" fontWeight="500" fill={vault.recoupTargetUgnot > 0 && recoupPct < 100 ? '#875810' : '#1D5E48'} textAnchor="end" fontFamily="IBM Plex Mono, monospace">
          {vault.recoupTargetUgnot > 0
            ? `${vault.recoupedUgnot.toLocaleString('en-US')} / ${vault.recoupTargetUgnot.toLocaleString('en-US')} ugnot (${recoupPct}%)`
            : 'Bypassed (0 ugnot target)'}
        </text>
        <rect x="46" y="48" width="628" height="10" rx="4" fill="#ECE9E2" />
        <rect
          x="46"
          y="48"
          width={Math.max(0, Math.round((628 * recoupPct) / 100))}
          height="10"
          rx="4"
          fill={recoupPct >= 100 ? '#1D5E48' : '#875810'}
        />
        <text x="46" y="70" fontSize="10" fill="#6C7482" fontFamily="IBM Plex Mono, monospace">
          {vault.recoupPayee ? `Payee: ${shortAddr(vault.recoupPayee)}` : 'Payee: none configured'}
        </text>
        <text x="674" y="70" fontSize="10" fill="#6C7482" textAnchor="end" fontFamily="IBM Plex Sans, sans-serif">
          100% of deposits until cap met
        </text>

        {/* Connector arrow 1 -> 2 */}
        <path d="M360 76 L360 92" stroke="#9EA4AE" strokeWidth="1.5" />
        <polygon points="356,88 364,88 360,94" fill="#9EA4AE" />

        {/* TIER 2: Zero-Dust 10,000 BPS Royalty Split */}
        <rect x="32" y="96" width="656" height="84" rx="8" fill="#FFFFFF" stroke={tier === 'TIER_2_ROYALTY' ? '#0F4C5C' : '#E2DFD7'} strokeWidth={tier === 'TIER_2_ROYALTY' ? '1.5' : '1'} />
        <text x="46" y="116" fontSize="12" fontWeight="600" fill="#181A1F" fontFamily="IBM Plex Sans, sans-serif">
          Tier 2 · Zero-Dust 10,000 BPS Royalty Split (Epoch v{vault.epochVersion})
        </text>
        <text x="674" y="116" fontSize="12" fontWeight="500" fill="#0F4C5C" textAnchor="end" fontFamily="IBM Plex Mono, monospace">
          {vault.totalTier2Ugnot.toLocaleString('en-US')} ugnot · {vault.totalDustAssignedUgnot} dust routed (0 lost)
        </text>

        {/* Stacked BPS bar */}
        <g>
          {stakeholders.map((st, idx) => {
            const innerW = barWidth - 28;
            const segW =
              idx === stakeholders.length - 1
                ? Math.max(4, 46 + innerW - (runningX === 32 ? 46 : runningX))
                : Math.max(4, Math.round((innerW * st.bps) / 10000));
            const xPos = idx === 0 ? 46 : runningX;
            runningX = xPos + segW;
            const fill = STAKEHOLDER_PALETTE[idx % STAKEHOLDER_PALETTE.length];
            return (
              <g key={st.address}>
                <rect
                  x={xPos}
                  y="128"
                  width={Math.max(2, segW - 2)}
                  height="20"
                  rx="3"
                  fill={fill}
                />
                {segW >= 88 && (
                  <text
                    x={xPos + (segW - 2) / 2}
                    y="142"
                    fontSize="10"
                    fontWeight="500"
                    fill="#FFFFFF"
                    textAnchor="middle"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {formatBpsPercent(st.bps)}
                    {st.isResidualSink ? ' *' : ''}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Stakeholder legend row */}
        <text x="46" y="168" fontSize="10" fill="#4A5260" fontFamily="IBM Plex Sans, sans-serif">
          {stakeholders
            .slice(0, 4)
            .map((s) => `${s.label} (${s.bps} bps${s.isResidualSink ? ', residual sink' : ''})`)
            .join('  ·  ')}
          {stakeholders.length > 4 ? `  ·  +${stakeholders.length - 4} more` : ''}
        </text>

        {/* Connector arrow 2 -> 3 */}
        <path d="M360 180 L360 194" stroke="#9EA4AE" strokeWidth="1.5" />
        <polygon points="356,190 364,190 360,196" fill="#9EA4AE" />

        {/* TIER 3: DAO Reserve Cap & Overflow */}
        <rect x="32" y="198" width="656" height="52" rx="8" fill="#FFFFFF" stroke={tier === 'TIER_3_OVERFLOW' ? '#9A3412' : '#E2DFD7'} strokeWidth={tier === 'TIER_3_OVERFLOW' ? '1.5' : '1'} />
        <text x="46" y="218" fontSize="12" fontWeight="600" fill="#181A1F" fontFamily="IBM Plex Sans, sans-serif">
          Tier 3 · DAO Reserve Overflow
        </text>
        <text x="674" y="218" fontSize="11" fontWeight="500" fill={vault.totalTier3Ugnot > 0 ? '#9A3412' : '#6C7482'} textAnchor="end" fontFamily="IBM Plex Mono, monospace">
          {epochCap > 0
            ? `Cap ${vault.currentEpoch.epochDistributedTier2.toLocaleString('en-US')} / ${epochCap.toLocaleString('en-US')} (${capPct}%) · Overflow ${vault.totalTier3Ugnot.toLocaleString('en-US')} ugnot`
            : 'Uncapped epoch (Tier 3 overflow inactive)'}
        </text>
        <rect x="46" y="229" width="628" height="8" rx="4" fill="#ECE9E2" />
        {epochCap > 0 && (
          <rect
            x="46"
            y="229"
            width={Math.max(0, Math.round((628 * capPct) / 100))}
            height="8"
            rx="4"
            fill={capPct >= 100 ? '#9A3412' : '#0F4C5C'}
          />
        )}
      </svg>
    </div>
  );
};
