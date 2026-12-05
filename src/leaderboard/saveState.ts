import { nicknameProblem } from './rules.ts';
import type { SubmitResult } from './client.ts';

export function nicknameError(nickname: string): string | null {
  const problem = nicknameProblem(nickname);
  if (problem === 'blocked') return "That name isn't allowed.";
  if (problem === 'length') return 'Use 3–16 characters.';
  if (problem) return 'Use letters, digits, spaces, _ or -.';
  return null;
}

/** A finished run owns its attempt, even after the player starts another game. */
export class ScoreSave {
  phase: 'ready' | 'saving' | 'saved' = 'ready';
  error: string | null = null;
  nickname = '';
  result: SubmitResult | null = null;
  private listeners = new Set<() => void>();

  readonly score: number;
  private readonly send: (nickname: string) => Promise<SubmitResult>;

  constructor(score: number, send: (nickname: string) => Promise<SubmitResult>) {
    this.score = score;
    this.send = send;
  }

  accept(result: SubmitResult): void {
    this.result = result;
    this.phase = result.ok ? 'saved' : 'ready';
    this.error = result.ok ? null : result.message;
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  start(nickname: string): boolean {
    if (this.phase !== 'ready' || this.score <= 0) return false;
    this.result = null;
    this.error = nicknameError(nickname);
    if (this.error) {
      this.emit();
      return false;
    }
    this.nickname = nickname.trim();
    this.phase = 'saving';
    this.emit(); // The card closes synchronously, before networking or token waits.
    void this.send(this.nickname).catch(() => ({ ok: false, message: "That run couldn't be saved." }))
      .then((result) => this.accept(result));
    return true;
  }
}
