export type SpeechServiceLike = {
  getVoices(): unknown[];
  speak(utterance: unknown): void;
};

export type SpeakResult =
  | { spoken: true }
  | { spoken: false; bannerText: string };

/**
 * Speaks `text` through the injected service. Any failure (missing service or
 * constructor, no voices, or a throwing service) is returned as data so the
 * caller can show the text in the banner instead. Never throws, never cancels.
 */
export function speak(
  service: SpeechServiceLike | undefined,
  utteranceCtor: (new (text: string) => unknown) | undefined,
  text: string,
): SpeakResult {
  try {
    if (service === undefined || utteranceCtor === undefined) {
      return { spoken: false, bannerText: text };
    }
    const voices = service.getVoices();
    if (!voices || voices.length === 0) {
      return { spoken: false, bannerText: text };
    }
    service.speak(new utteranceCtor(text));
    return { spoken: true };
  } catch {
    return { spoken: false, bannerText: text };
  }
}
