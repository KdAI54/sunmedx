export interface QueuedMutation {
  id: string;
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body: unknown;
  queuedAt: string;
}

const memoryQueue: QueuedMutation[] = [];

export function enqueueOfflineMutation(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body: unknown
): QueuedMutation {
  const item: QueuedMutation = {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    path,
    method,
    body,
    queuedAt: new Date().toISOString(),
  };
  memoryQueue.push(item);
  return item;
}

export function getQueuedMutations(): QueuedMutation[] {
  return [...memoryQueue];
}

export async function flushOfflineMutations(
  executor: (item: QueuedMutation) => Promise<void>
): Promise<number> {
  let synced = 0;
  while (memoryQueue.length > 0) {
    const next = memoryQueue[0];
    await executor(next);
    memoryQueue.shift();
    synced += 1;
  }
  return synced;
}
