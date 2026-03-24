export type IndexerRuntimeStatus = 'starting' | 'running' | 'stopping' | 'stopped' | 'error';

export interface IndexerHealth {
  status: IndexerRuntimeStatus;
  lastSyncedBlock: number;
  lastHeartbeatAt: number | null;
  lastError: string | null;
  watchedWalletCount: number;
}
