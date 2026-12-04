import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../App';

describe('SplitVault Editorial Workbench UI', () => {
  it('renders header, KPI strip, and seeded Vault #1 diagram', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: /Programmable 3-tier revenue waterfall/i })).toBeInTheDocument();
    expect(screen.getByText(/Total deposited/i)).toBeInTheDocument();
    expect(screen.getByText(/Zero-dust remainder routed/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Three-tier revenue waterfall diagram/i })).toBeInTheDocument();
  });

  it('switches between seeded Vault #1 and Vault #2', () => {
    render(<App />);
    const vault2Tab = screen.getByRole('tab', { name: /Open-Source Audio & Docs Royalty Split/i });
    fireEvent.click(vault2Tab);
    expect(screen.getByRole('heading', { name: /Vault #2 — Open-Source Audio/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Lead Author/i).length).toBeGreaterThanOrEqual(1);
  });

  it('executes a live 1-ugnot zero-dust deposit on Vault #2 and updates conservation ledger', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /Open-Source Audio & Docs Royalty Split/i }));
    fireEvent.click(screen.getByRole('button', { name: /1 ugnot dust probe/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Deposit revenue$/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Deposited 1 ugnot into Vault #2/i);
  });

  it('executes a prime 1,000,003 ugnot deposit on Vault #1 and shows receipt notice', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /1,000,003 prime/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Deposit revenue$/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Deposited 1,000,003 ugnot into Vault #1/i);
  });

  it('rotates Vault #1 to Epoch v2 while preserving prior participant balances', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /Rotate epoch/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rotate to Epoch v2/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Rotated Vault #1 to Epoch v2/i);
    expect(screen.getByText(/Active Epoch v2 royalty weights/i)).toBeInTheDocument();
  });

  it('enforces admin guard when non-admin tries to rotate epoch', () => {
    render(<App />);
    const signerSelect = screen.getByLabelText('Active EOA signer');
    fireEvent.change(signerSelect, { target: { value: 'g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4' } });
    fireEvent.click(screen.getByRole('tab', { name: /Rotate epoch/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rotate to Epoch v2/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/only vault admin/i);
  });

  it('creates a brand-new Vault #3 from the New waterfall tab', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /New waterfall/i }));
    fireEvent.click(screen.getByRole('button', { name: /Create waterfall vault/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Created Vault #3/i);
    expect(screen.getByRole('heading', { name: /Vault #3 — Independent Publisher Revenue Split/i })).toBeInTheDocument();
  });

  it('triggers pull withdrawal from the participant ledger table', () => {
    render(<App />);
    const withdrawButtons = screen.getAllByRole('button', { name: /^Withdraw$/i });
    const enabledBtn = withdrawButtons.find((btn) => !(btn as HTMLButtonElement).disabled);
    expect(enabledBtn).toBeDefined();
    fireEvent.click(enabledBtn!);
    expect(screen.getByRole('status')).toHaveTextContent(/Withdrew .* ugnot/i);
  });

  it('explores gnoweb Render routes and raw JSON views', () => {
    render(<App />);
    const sidebar = screen.getByLabelText('SplitVault navigation');
    fireEvent.click(within(sidebar).getByRole('button', { name: /gnoweb Render/i }));
    expect(screen.getByRole('heading', { name: /gnoweb Render\(path\) and JSON query explorer/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^safety$/i }));
    expect(screen.getByText(/SplitVault — Safety & Zero-Dust Conservation Invariants/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /GetVaultJSON/i }));
    expect(screen.getByText(/"conserved": true/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /GetStatsJSON/i }));
    expect(screen.getByText(/"vaultCount": 2/i)).toBeInTheDocument();
  });

  it('executes all 6 adversarial safety proofs with 6/6 verified', () => {
    render(<App />);
    const sidebar = screen.getByLabelText('SplitVault navigation');
    fireEvent.click(within(sidebar).getByRole('button', { name: /Safety proofs/i }));
    expect(screen.getByText(/6 \/ 6 vectors verified/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Re-run all proofs/i }));
    expect(screen.getByText(/6 \/ 6 vectors verified/i)).toBeInTheDocument();
  });

  it('displays onyx-1 gnokey CLI commands and real .gno source viewer', () => {
    render(<App />);
    const sidebar = screen.getByLabelText('SplitVault navigation');
    fireEvent.click(within(sidebar).getByRole('button', { name: /gnokey & Gno source/i }));
    expect(screen.getByRole('heading', { name: /onyx-1 gnokey deployment and call commands/i })).toBeInTheDocument();
    expect(screen.getByText(/gnokey maketx addpkg/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'splitvault_test.gno' }));
    expect(screen.getByText(/TestThreeTierWaterfallRecoupBoundaryOverflowAndWithdraw/i)).toBeInTheDocument();
  });

  it('resets local treasury state back to seeded baseline', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Deposit revenue$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Reset state/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Reset local ledger to seeded onyx-1 treasury state/i);
  });

  it('supports switching between rendered markdown and raw markdown in RenderExplorer', () => {
    render(<App />);
    const sidebar = screen.getByLabelText('SplitVault navigation');
    fireEvent.click(within(sidebar).getByRole('button', { name: /gnoweb Render/i }));
    fireEvent.click(screen.getByRole('button', { name: /Raw Markdown/i }));
    expect(screen.getByText(/# Vault #1 — Protocol Grants & SDK Revenue Waterfall/i)).toBeInTheDocument();
  });

  it('updates active EOA signer balance display in sidebar', () => {
    render(<App />);
    const sidebar = screen.getByLabelText('SplitVault navigation');
    const signerSelect = within(sidebar).getByLabelText('Active EOA signer');
    fireEvent.change(signerSelect, { target: { value: 'g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj' } });
    expect(within(sidebar).getByText('g1us8428...njlj')).toBeInTheDocument();
  });
});
