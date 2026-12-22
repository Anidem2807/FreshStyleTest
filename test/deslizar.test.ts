import { describe, expect, it } from 'vitest';
import { alcanza } from '../src/web/components/deslizar';

describe('deslizar', () => {
  it('cuenta un arrastre largo aunque sea lento', () => expect(alcanza(100, 2000, 358)).toBe(true));
  it('cuenta un movimiento corto y rápido', () => expect(alcanza(50, 80, 358)).toBe(true));
  it('ignora un arrastre corto y lento', () => expect(alcanza(50, 600, 358)).toBe(false));
  it('ignora un temblor del dedo aunque sea rápido', () => expect(alcanza(15, 10, 358)).toBe(false));
});
