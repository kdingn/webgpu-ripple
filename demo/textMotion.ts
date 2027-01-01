import type { Letter } from "./textLayout.ts";

export interface MovingLetter extends Letter {
  opacity: number;
  target: Letter;
  isLeaving: boolean;
}

/** 目標との差が 1/e になるまでの時間 [s] */
const EASE_TIME = 0.07;
/** 目標との差がこれより小さくなったら止める [セル] */
const SETTLED = 0.02;

/** 文字が変わるときに、残る文字を滑らかに動かし、増減する文字を薄く出し入れする */
export class TextMotion {
  #letters: MovingLetter[] = [];
  #isMoving = false;

  get letters(): readonly MovingLetter[] {
    return this.#letters;
  }

  moveTo(targets: readonly Letter[]): void {
    const current = this.#letters.filter(({ isLeaving }) => !isLeaving);
    const shorter = Math.min(current.length, targets.length);
    const isSame = (i: number, j: number) =>
      current[i].character === targets[j].character;
    // 前からと後ろからの両方で、同じ文字が続くところを残す
    let head = 0;
    while (head < shorter && isSame(head, head)) head++;
    let tail = 0;
    while (
      tail < shorter - head &&
      isSame(current.length - 1 - tail, targets.length - 1 - tail)
    ) {
      tail++;
    }

    const added = targets.length - current.length;
    const kept = new Map<Letter, MovingLetter>();
    current.forEach((letter, i) => {
      const isInTail = i >= current.length - tail;
      if (i < head || isInTail) {
        letter.target = targets[isInTail ? i + added : i];
        kept.set(letter.target, letter);
      } else {
        letter.isLeaving = true;
      }
    });
    this.#letters = [
      ...this.#letters.filter(({ isLeaving }) => isLeaving),
      ...targets.map(
        (target) =>
          kept.get(target) ?? {
            ...target,
            target,
            opacity: 0,
            isLeaving: false,
          },
      ),
    ];
    this.#isMoving = true;
  }

  /** 1 セルの見た目の大きさが変わるときに、文字の見た目を保つ */
  rescale(ratio: number): void {
    for (const letter of this.#letters) {
      letter.x *= ratio;
      letter.y *= ratio;
      letter.fontSize *= ratio;
    }
  }

  /** elapsed 秒進める。描き直す必要があれば true を返す */
  advance(elapsed: number): boolean {
    if (!this.#isMoving) return false;
    const remaining = Math.exp(-elapsed / EASE_TIME);
    const approach = (value: number, target: number) =>
      target + (value - target) * remaining;
    this.#isMoving = false;
    for (const letter of this.#letters) {
      const { target } = letter;
      const targetOpacity = letter.isLeaving ? 0 : 1;
      letter.x = approach(letter.x, target.x);
      letter.y = approach(letter.y, target.y);
      letter.fontSize = approach(letter.fontSize, target.fontSize);
      letter.opacity = approach(letter.opacity, targetOpacity);
      const difference = Math.max(
        Math.abs(letter.x - target.x),
        Math.abs(letter.y - target.y),
        Math.abs(letter.fontSize - target.fontSize),
        Math.abs(letter.opacity - targetOpacity),
      );
      if (difference > SETTLED) this.#isMoving = true;
      else Object.assign(letter, target, { opacity: targetOpacity });
    }
    this.#letters = this.#letters.filter(
      ({ isLeaving, opacity }) => !isLeaving || opacity > 0,
    );
    return true;
  }
}
