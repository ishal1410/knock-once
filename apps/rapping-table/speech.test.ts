import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { speak } from './speech.ts';
import type { SpeechServiceLike } from './speech.ts';

class FakeUtterance {
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}

describe('speech.ts', () => {
  // Feature: rapping-table, Property 9
  // **Validates: Requirements 8.1, 8.2, 8.3**
  it('Property 9: falls back to the banner under every failure mode', () => {
    const modes = ['noService', 'noCtor', 'throwingSpeak'] as const;
    fc.assert(
      fc.property(fc.constantFrom(...modes), fc.string(), (mode, text) => {
        let service: SpeechServiceLike | undefined = {
          getVoices: () => ['v'],
          speak: () => {
            if (mode === 'throwingSpeak') throw new Error('boom');
          },
        };
        let ctor: (new (t: string) => unknown) | undefined = FakeUtterance;
        if (mode === 'noService') service = undefined;
        if (mode === 'noCtor') ctor = undefined;
        expect(speak(service, ctor, text)).toEqual({ spoken: false, bannerText: text });
      }),
      { numRuns: 100 },
    );
  });

  it('still speaks when getVoices() is empty (voices load asynchronously)', () => {
    const spoken: unknown[] = [];
    const service = {
      getVoices: () => [],
      speak: (u: unknown) => {
        spoken.push(u);
      },
    };
    expect(speak(service, FakeUtterance, 'hi')).toEqual({ spoken: true });
    expect(spoken).toHaveLength(1);
    expect((spoken[0] as FakeUtterance).text).toBe('hi');
  });

  // Validates: Requirements 7.1, 7.2, 7.4
  it('speaks once with the exact text and never cancels', () => {
    const spoken: unknown[] = [];
    let cancels = 0;
    const service = {
      getVoices: () => ['v'],
      speak: (u: unknown) => {
        spoken.push(u);
      },
      cancel: () => {
        cancels++;
      },
    };
    const result = speak(service, FakeUtterance, 'hello there');
    expect(result).toEqual({ spoken: true });
    expect(spoken).toHaveLength(1);
    expect((spoken[0] as FakeUtterance).text).toBe('hello there');
    expect(cancels).toBe(0);
  });
});
