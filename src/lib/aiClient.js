// Chrome built-in AI (on-device Gemini Nano) wrappers.
// We only use built-ins: Rewriter/Prompt, Translator, LanguageDetector.

class AIUnavailableError extends Error {
  constructor(message = 'Chrome built-in AI unavailable. Enable Prompt API for the Web.') {
    super(message);
    this.name = 'AIUnavailableError';
    this.code = 'AI_UNAVAILABLE';
  }
}

async function ensureRewriterSession() {
  // Try Rewriter API first if present
  const ai = globalThis.ai || globalThis.window?.ai || globalThis.navigator?.ai;
  if (ai?.rewriter?.create) {
    return ai.rewriter.create({});
  }
  // Fallback: Prompt/assistant API
  if (ai?.assistant?.create) {
    return ai.assistant.create({});
  }
  throw new AIUnavailableError();
}

async function ensureTranslator() {
  const ai = globalThis.ai || globalThis.window?.ai || globalThis.navigator?.ai;
  if (ai?.translator?.create) {
    return ai.translator.create({});
  }
  throw new AIUnavailableError();
}

async function ensureLanguageDetector() {
  const ai = globalThis.ai || globalThis.window?.ai || globalThis.navigator?.ai;
  if (ai?.languageDetector?.create) {
    return ai.languageDetector.create({});
  }
  throw new AIUnavailableError();
}

export async function simplify(text) {
  if (!text || !text.trim()) return '';
  const session = await ensureRewriterSession();
  // Try rewriter.rewrite; otherwise assistant.prompt
  if (session?.rewrite) {
    return session.rewrite(text, {
      // Generic instruction for simplification
      instructions: 'Rewrite the text in simpler, clearer language while preserving meaning.',
    });
  }
  if (session?.prompt) {
    const prompt = `Simplify the following text while preserving meaning.\n\n===\n${text}`;
    return session.prompt(prompt);
  }
  throw new AIUnavailableError();
}

export async function detectLanguage(text) {
  if (!text || !text.trim()) return 'und';
  const detector = await ensureLanguageDetector();
  if (detector?.detect) {
    const result = await detector.detect(text);
    // Expected to return a BCP-47 code or object; normalize to string if object.
    if (typeof result === 'string') return result;
    if (result?.language) return result.language;
  }
  // If detector unavailable, we surface as unavailable
  throw new AIUnavailableError();
}

export async function translate(text, target) {
  if (!text || !text.trim()) return '';
  const translator = await ensureTranslator();
  if (translator?.translate) {
    return translator.translate(text, { to: target });
  }
  throw new AIUnavailableError();
}

export { AIUnavailableError };

