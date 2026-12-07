import { createUndoStack } from '@ui-sdk/core';
import type { ContributionLevel, Matrix } from '../types';
import { cellAt, clampLevel, cloneMatrix, emptyMatrix, matrixWidth } from './matrix-utils';

export type MatrixListener = (matrix: Matrix) => void;

interface MatrixSnapshot {
  matrix: Matrix;
  label: string | undefined;
}

export class MatrixStore {
  private matrix: Matrix;
  private width: number;
  private label: string | undefined;
  private undoStack: ReturnType<typeof createUndoStack<MatrixSnapshot>>;
  private readonly listeners = new Set<MatrixListener>();
  private isPointerDown = false;
  private activeBrush: ContributionLevel = 4;
  private currentStrokeBrush: ContributionLevel = 4;

  constructor(initialWidth: number = 24, initialMatrix?: Matrix, initialLabel?: string) {
    const w = initialMatrix && initialMatrix.length === 7 ? matrixWidth(initialMatrix) : 0;
    if (initialMatrix && w > 0) {
      this.width = Math.max(1, Math.min(53, w));
      this.matrix = cloneMatrix(initialMatrix);
    } else {
      this.width = Math.max(1, Math.min(53, initialWidth));
      this.matrix = emptyMatrix(this.width);
    }
    this.label = initialLabel;
    this.undoStack = createUndoStack(this.snapshot());
  }

  private snapshot(): MatrixSnapshot {
    return { matrix: this.getMatrix(), label: this.label };
  }

  private commit(next: Matrix, label?: string): void {
    this.matrix = next;
    this.width = Math.max(1, Math.min(53, matrixWidth(next) || this.width));
    if (label !== undefined) this.label = label;
    this.undoStack.record(this.snapshot());
    this.notify();
  }

  public getMatrix(): Matrix {
    return cloneMatrix(this.matrix);
  }

  public getWidth(): number {
    return this.width;
  }

  public getHeight(): number {
    return 7;
  }

  public getLabel(): string | undefined {
    return this.label;
  }

  public getActiveBrush(): ContributionLevel {
    return this.activeBrush;
  }

  public setActiveBrush(level: ContributionLevel): void {
    this.activeBrush = level;
  }

  public reset(newMatrix: Matrix, label?: string): void {
    this.width = Math.max(1, Math.min(53, matrixWidth(newMatrix) || 24));
    this.matrix = cloneMatrix(newMatrix);
    this.label = label;
    this.undoStack = createUndoStack(this.snapshot());
    this.notify();
  }

  public setMatrix(newMatrix: Matrix, label?: string): void {
    this.commit(cloneMatrix(newMatrix), label);
  }

  public setCell(row: number, col: number, level: ContributionLevel): void {
    const targetRow = this.matrix[row];
    if (!targetRow || col < 0 || col >= this.width || targetRow[col] === level) return;
    targetRow[col] = level;
    this.notify();
  }

  public commitPaint(): void {
    this.undoStack.record(this.snapshot());
  }

  public setWidth(newWidth: number): void {
    const clamped = Math.max(1, Math.min(53, newWidth));
    if (clamped === this.width) return;
    const resized = Array.from({ length: 7 }, (_row, rowIdx) =>
      Array.from({ length: clamped }, (_col, colIdx): ContributionLevel =>
        colIdx < this.width ? cellAt(this.matrix, rowIdx, colIdx) : 0
      )
    );
    this.commit(resized);
  }

  public clear(): void {
    this.commit(emptyMatrix(this.width));
  }

  public invert(): void {
    this.commit(this.matrix.map((row) => row.map((v) => clampLevel(4 - v))));
  }

  public nudge(dx: number, dy: number): void {
    const next = emptyMatrix(this.width);
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < this.width; c++) {
        const nr = r + dy;
        const nc = c + dx;
        const target = next[nr];
        if (target && nc >= 0 && nc < this.width) {
          target[nc] = cellAt(this.matrix, r, c);
        }
      }
    }
    this.commit(next);
  }

  public flipHorizontal(): void {
    this.commit(this.matrix.map((row) => row.toReversed()));
  }

  public flipVertical(): void {
    this.commit(this.matrix.toReversed().map((row) => row.slice()));
  }

  public subscribe(listener: MatrixListener): () => void {
    this.listeners.add(listener);
    listener(this.getMatrix());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const copy = this.getMatrix();
    this.listeners.forEach((fn) => fn(copy));
  }

  public canUndo(): boolean {
    return this.undoStack.canUndo();
  }

  public canRedo(): boolean {
    return this.undoStack.canRedo();
  }

  private applyHistory(state: MatrixSnapshot | undefined): void {
    if (!state || state.matrix.length !== 7) return;
    this.width = matrixWidth(state.matrix) || this.width;
    this.matrix = cloneMatrix(state.matrix);
    this.label = state.label;
    this.notify();
  }

  public undo(): void {
    if (this.canUndo()) this.applyHistory(this.undoStack.undo());
  }

  public redo(): void {
    if (this.canRedo()) this.applyHistory(this.undoStack.redo());
  }

  public handlePointerDown(row: number, col: number): void {
    if (row < 0 || row >= 7 || col < 0 || col >= this.width) return;
    this.isPointerDown = true;
    const current = cellAt(this.matrix, row, col);
    this.currentStrokeBrush =
      this.activeBrush === 0 || current === this.activeBrush ? 0 : this.activeBrush;
    this.setCell(row, col, this.currentStrokeBrush);
  }

  public handlePointerEnter(row: number, col: number): void {
    if (this.isPointerDown) this.setCell(row, col, this.currentStrokeBrush);
  }

  public handlePointerUp(): void {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    this.commitPaint();
  }
}
