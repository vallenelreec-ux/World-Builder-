export type DiagnosticLogLevel = 'info' | 'warn' | 'error';

export interface DiagnosticLogEntry {
  id: number;
  time: string;
  level: DiagnosticLogLevel;
  source: string;
  message: string;
}

const MAX_ENTRIES = 200;
let nextId = 1;
const entries: DiagnosticLogEntry[] = [];
const listeners = new Set<() => void>();
let globalCaptureInstalled = false;

function formatTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function pushDiagnosticLog(
  level: DiagnosticLogLevel,
  source: string,
  message: string,
): void {
  const clean = message.trim();
  if (!clean) return;
  entries.push({
    id: nextId++,
    time: formatTime(new Date()),
    level,
    source,
    message: clean,
  });
  if (entries.length > MAX_ENTRIES) {
    entries.splice(0, entries.length - MAX_ENTRIES);
  }
  emit();
}

export function getDiagnosticLogs(): readonly DiagnosticLogEntry[] {
  return entries;
}

export function clearDiagnosticLogs(): void {
  if (entries.length === 0) return;
  entries.length = 0;
  emit();
}

export function subscribeDiagnosticLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function installGlobalDiagnosticsCapture(): () => void {
  if (globalCaptureInstalled || typeof window === 'undefined') {
    return () => {};
  }
  globalCaptureInstalled = true;

  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  console.warn = (...args: unknown[]) => {
    origWarn(...args);
    pushDiagnosticLog('warn', 'console', args.map(String).join(' '));
  };

  console.error = (...args: unknown[]) => {
    origError(...args);
    pushDiagnosticLog('error', 'console', args.map(String).join(' '));
  };

  const onError = (event: ErrorEvent) => {
    pushDiagnosticLog('error', 'window', event.message || 'Unhandled error');
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
    pushDiagnosticLog('error', 'promise', reason || 'Unhandled rejection');
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    console.warn = origWarn;
    console.error = origError;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    globalCaptureInstalled = false;
  };
}
