export interface WorldCommand {
  readonly type: string;
  readonly label: string;
  execute(): void;
  undo(): void;
  redo(): void;
}

export interface CommandHistorySnapshot {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel: string | null;
  redoLabel: string | null;
}

export class CommandHistory {
  private undoStack: WorldCommand[] = [];
  private redoStack: WorldCommand[] = [];
  private maxDepth: number;
  private listeners = new Set<() => void>();

  constructor(maxDepth = 120) {
    this.maxDepth = Math.max(10, Math.trunc(maxDepth));
  }

  execute(command: WorldCommand): void {
    command.execute();
    this.pushToUndo(command);
  }

  /**
   * Records a command whose initial forward mutation already occurred interactively
   * (e.g. a completed brush stroke) without re-executing `execute()`.
   */
  pushExecuted(command: WorldCommand): void {
    this.pushToUndo(command);
  }

  private pushToUndo(command: WorldCommand): void {
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.emit();
  }

  undo(): WorldCommand | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    cmd.undo();
    this.redoStack.push(cmd);
    this.emit();
    return cmd;
  }

  redo(): WorldCommand | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    cmd.redo();
    this.undoStack.push(cmd);
    this.emit();
    return cmd;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    if (this.undoStack.length === 0 && this.redoStack.length === 0) return;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.emit();
  }

  getSnapshot(): CommandHistorySnapshot {
    const lastUndo = this.undoStack[this.undoStack.length - 1];
    const lastRedo = this.redoStack[this.redoStack.length - 1];
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      undoLabel: lastUndo ? lastUndo.label : null,
      redoLabel: lastRedo ? lastRedo.label : null,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
