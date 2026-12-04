import { REALM_PATH } from './splitVaultRealm';

export const RPC_ENDPOINT = 'https://rpc.onyx.testnets.gno.land:443';
export const DEFAULT_CHAIN_ID = 'onyx-1';
export const DEFAULT_KEY_NAME = 'tavern-builder';

export function buildAddPkgCommand(): string {
  return [
    'gnokey maketx addpkg `',
    `  -pkgpath "${REALM_PATH}" \``,
    '  -pkgdir ".\\gno\\r\\cocvn157\\splitvault" `',
    '  -max-deposit "50000000ugnot" `',
    '  -gas-fee 100000ugnot -gas-wanted 8000000 `',
    `  -chainid "${DEFAULT_CHAIN_ID}" -remote "${RPC_ENDPOINT}" \``,
    `  ${DEFAULT_KEY_NAME}`,
  ].join('\n');
}

export function buildCreateWaterfallCommand(opts: {
  title: string;
  recoupPayee: string;
  recoupTargetUgnot: number;
  stakeholdersSpec: string;
  residualIndex: number;
  epochCapUgnot: number;
  daoReserve: string;
}): string {
  return [
    'gnokey maketx call `',
    `  -pkgpath "${REALM_PATH}" \``,
    '  -func "CreateWaterfall" `',
    `  -args "${opts.title}" \``,
    `  -args "${opts.recoupPayee}" \``,
    `  -args "${opts.recoupTargetUgnot}" \``,
    `  -args "${opts.stakeholdersSpec}" \``,
    `  -args "${opts.residualIndex}" \``,
    `  -args "${opts.epochCapUgnot}" \``,
    `  -args "${opts.daoReserve}" \``,
    '  -gas-fee 100000ugnot -gas-wanted 8000000 `',
    `  -chainid "${DEFAULT_CHAIN_ID}" -remote "${RPC_ENDPOINT}" \``,
    `  ${DEFAULT_KEY_NAME}`,
  ].join('\n');
}

export function buildDepositRevenueCommand(vaultId: number, amountUgnot: number, memo: string): string {
  return [
    'gnokey maketx call `',
    `  -pkgpath "${REALM_PATH}" \``,
    '  -func "DepositRevenue" `',
    `  -args "${vaultId}" \``,
    `  -args "${memo}" \``,
    `  -send "${amountUgnot}ugnot" \``,
    '  -gas-fee 100000ugnot -gas-wanted 8000000 `',
    `  -chainid "${DEFAULT_CHAIN_ID}" -remote "${RPC_ENDPOINT}" \``,
    `  ${DEFAULT_KEY_NAME}`,
  ].join('\n');
}

export function buildRotateSplitCommand(
  vaultId: number,
  stakeholdersSpec: string,
  residualIndex: number,
  newEpochCapUgnot: number,
  daoReserve: string,
): string {
  return [
    'gnokey maketx call `',
    `  -pkgpath "${REALM_PATH}" \``,
    '  -func "RotateSplitConfig" `',
    `  -args "${vaultId}" \``,
    `  -args "${stakeholdersSpec}" \``,
    `  -args "${residualIndex}" \``,
    `  -args "${newEpochCapUgnot}" \``,
    `  -args "${daoReserve}" \``,
    '  -gas-fee 100000ugnot -gas-wanted 8000000 `',
    `  -chainid "${DEFAULT_CHAIN_ID}" -remote "${RPC_ENDPOINT}" \``,
    `  ${DEFAULT_KEY_NAME}`,
  ].join('\n');
}

export function buildWithdrawShareCommand(vaultId: number): string {
  return [
    'gnokey maketx call `',
    `  -pkgpath "${REALM_PATH}" \``,
    '  -func "WithdrawShare" `',
    `  -args "${vaultId}" \``,
    '  -gas-fee 100000ugnot -gas-wanted 5000000 `',
    `  -chainid "${DEFAULT_CHAIN_ID}" -remote "${RPC_ENDPOINT}" \``,
    `  ${DEFAULT_KEY_NAME}`,
  ].join('\n');
}

export function buildRenderQueryCommand(routePath: string): string {
  const clean = routePath.trim().replace(/^\/+/, '');
  return [
    'gnokey query vm/qrender `',
    `  -data "${REALM_PATH}:${clean}" \``,
    `  -remote "${RPC_ENDPOINT}"`,
  ].join('\n');
}
