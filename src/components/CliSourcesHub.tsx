import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { GNO_SOURCE_FILES } from '../engine/gnoSources';
import {
  buildAddPkgCommand,
  buildCreateWaterfallCommand,
  buildDepositRevenueCommand,
  buildRenderQueryCommand,
  buildRotateSplitCommand,
  buildWithdrawShareCommand,
} from '../engine/gnokeyCli';
import { DEMO_PERSONAS, WaterfallVault } from '../engine/splitVaultRealm';

interface CliSourcesHubProps {
  vault: WaterfallVault;
}

export const CliSourcesHub: React.FC<CliSourcesHubProps> = ({ vault }) => {
  const [selectedFile, setSelectedFile] = useState(GNO_SOURCE_FILES[2].filename);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile =
    GNO_SOURCE_FILES.find((f) => f.filename === selectedFile) ?? GNO_SOURCE_FILES[0];

  const [ , recoup, core, builder, security, dao] = DEMO_PERSONAS;
  const sampleSpec = `${core.address}:Core Dev:3333,${builder.address}:Design Guild:3333,${security.address}:Audit Pool:3334`;
  const rotateSpec = `${core.address}:Core Dev:5000,${builder.address}:Design Guild:3000,${security.address}:Audit Pool:2000`;

  const commands = [
    {
      id: 'addpkg',
      title: '1. Deploy SplitVault realm to onyx-1',
      cmd: buildAddPkgCommand(),
    },
    {
      id: 'create',
      title: '2. Create 3-tier waterfall (CreateWaterfall)',
      cmd: buildCreateWaterfallCommand({
        title: 'Protocol Grants Revenue Waterfall',
        recoupPayee: recoup.address,
        recoupTargetUgnot: 500000,
        stakeholdersSpec: sampleSpec,
        residualIndex: 0,
        epochCapUgnot: 1200000,
        daoReserve: dao.address,
      }),
    },
    {
      id: 'deposit',
      title: `3. Deposit prime revenue into Vault #${vault.id} (DepositRevenue)`,
      cmd: buildDepositRevenueCommand(vault.id, 1000003, 'Prime zero-dust settlement'),
    },
    {
      id: 'rotate',
      title: `4. Rotate future epoch BPS weights (RotateSplitConfig)`,
      cmd: buildRotateSplitCommand(vault.id, rotateSpec, 0, 1500000, dao.address),
    },
    {
      id: 'withdraw',
      title: `5. Pull accrued share via CEI (WithdrawShare)`,
      cmd: buildWithdrawShareCommand(vault.id),
    },
    {
      id: 'render',
      title: `6. Query deterministic gnoweb Render("vault/${vault.id}")`,
      cmd: buildRenderQueryCommand(`vault/${vault.id}`),
    },
  ];

  const copyText = (id: string, text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="panel" style={{ marginBottom: 0 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">onyx-1 gnokey deployment and call commands</h2>
            <p className="panel-subtitle">
              Copy-ready PowerShell commands for key <span className="mono">tavern-builder</span>{' '}
              (<span className="mono">g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4</span>)
            </p>
          </div>
        </div>

        <div className="grid-equal">
          {commands.map((item) => (
            <div
              key={item.id}
              style={{
                border: '1px solid #E2DFD7',
                borderRadius: 12,
                padding: 14,
                background: '#FAF9F6',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 500 }}>{item.title}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyText(item.id, item.cmd)}
                >
                  {copiedId === item.id ? (
                    <>
                      <Check size={14} strokeWidth={1.5} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy size={14} strokeWidth={1.5} />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="code-block" style={{ margin: 0, background: '#FFFFFF' }}>
                {item.cmd}
              </pre>
            </div>
          ))}
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 0 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Gno v0.9 realm source files</h2>
            <p className="panel-subtitle">
              {activeFile.path} — {activeFile.role}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => copyText(`src-${activeFile.filename}`, activeFile.content)}
          >
            {copiedId === `src-${activeFile.filename}` ? (
              <>
                <Check size={14} strokeWidth={1.5} />
                Copied source
              </>
            ) : (
              <>
                <Copy size={14} strokeWidth={1.5} />
                Copy source
              </>
            )}
          </button>
        </div>

        <div className="tab-bar">
          {GNO_SOURCE_FILES.map((file) => (
            <button
              key={file.filename}
              type="button"
              className={`tab-btn mono ${selectedFile === file.filename ? 'active' : ''}`}
              onClick={() => setSelectedFile(file.filename)}
            >
              {file.filename}
            </button>
          ))}
        </div>

        <pre className="code-block" style={{ maxHeight: 460 }}>
          {activeFile.content}
        </pre>
      </div>
    </div>
  );
};
