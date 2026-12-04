import React, { useState } from 'react';
import { REALM_PATH, SplitVaultRealm } from '../engine/splitVaultRealm';
import { MarkdownRenderer } from './MarkdownRenderer';

interface RenderExplorerProps {
  realm: SplitVaultRealm;
  selectedVaultId: number;
}

export const RenderExplorer: React.FC<RenderExplorerProps> = ({
  realm,
  selectedVaultId,
}) => {
  const [route, setRoute] = useState<string>(`vault/${selectedVaultId}`);
  const [mode, setMode] = useState<'rendered' | 'markdown' | 'vaultJson' | 'statsJson'>('rendered');

  const markdown = realm.render(route);
  const vaultJson = JSON.stringify(JSON.parse(realm.getVaultJSON(selectedVaultId)), null, 2);
  const statsJson = JSON.stringify(JSON.parse(realm.getStatsJSON()), null, 2);

  return (
    <div className="panel" style={{ marginBottom: 0 }}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">gnoweb Render(path) and JSON query explorer</h2>
          <p className="panel-subtitle mono">
            {REALM_PATH}:{route || '/'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: '', label: 'Home (/)' },
            { id: `vault/${selectedVaultId}`, label: `vault/${selectedVaultId}` },
            { id: 'audit', label: 'audit' },
            { id: 'safety', label: 'safety' },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              className={`btn btn-sm ${route === btn.id ? 'btn-primary' : ''}`}
              onClick={() => {
                setRoute(btn.id);
                if (mode !== 'rendered' && mode !== 'markdown') setMode('rendered');
              }}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      <div className="tab-bar">
        <button
          type="button"
          className={`tab-btn ${mode === 'rendered' ? 'active' : ''}`}
          onClick={() => setMode('rendered')}
        >
          Rendered view
        </button>
        <button
          type="button"
          className={`tab-btn ${mode === 'markdown' ? 'active' : ''}`}
          onClick={() => setMode('markdown')}
        >
          Raw Markdown
        </button>
        <button
          type="button"
          className={`tab-btn ${mode === 'vaultJson' ? 'active' : ''}`}
          onClick={() => setMode('vaultJson')}
        >
          GetVaultJSON({selectedVaultId})
        </button>
        <button
          type="button"
          className={`tab-btn ${mode === 'statsJson' ? 'active' : ''}`}
          onClick={() => setMode('statsJson')}
        >
          GetStatsJSON()
        </button>
      </div>

      {mode === 'rendered' && (
        <MarkdownRenderer
          markdown={markdown}
          onNavigate={(nextRoute) => setRoute(nextRoute)}
        />
      )}
      {mode === 'markdown' && <pre className="code-block">{markdown}</pre>}
      {mode === 'vaultJson' && <pre className="code-block">{vaultJson}</pre>}
      {mode === 'statsJson' && <pre className="code-block">{statsJson}</pre>}
    </div>
  );
};
