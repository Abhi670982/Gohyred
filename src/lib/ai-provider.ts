import { usageService } from "./usageService";
import { getGeminiApiKey } from "./gemini";

export type AIProvider = 'gemini' | 'openai' | 'claude' | 'groq';

export interface AIProviderConfig {
  allowed: boolean;
  provider?: AIProvider;
  key?: string;
  error?: string;
  code?: string;
}

/**
 * Core AI Provider Layer.
 * Exclusively uses Gohyred's internal AI provider and subscription-based access.
 */
export async function getAIConfig(
  userId: string,
  featureName: string,
  clerkUserId?: string,
  defaultProvider: AIProvider = 'gemini',
  skipIncrement: boolean = false
): Promise<AIProviderConfig> {
  if (!skipIncrement) {
    // Check Subscription & Daily Limits via Usage Service
    const gateResult = await usageService.checkAndIncrement(userId, featureName, clerkUserId);

    if (!gateResult.allowed) {
      console.log(`[AI Request] Feature: ${featureName} | Limit Reached | Reason: ${gateResult.message}`);
      return {
        allowed: false,
        error: gateResult.message || 'Daily AI limit reached.',
        code: gateResult.code || 'AI_LIMIT_REACHED'
      };
    }
  }

  // Determine Gohyred Platform Key
  let platformKey = '';
  if (defaultProvider === 'openai') {
    platformKey = process.env.OPENAI_API_KEY || '';
  } else if (defaultProvider === 'gemini') {
    platformKey = getGeminiApiKey() || '';
  } else if (defaultProvider === 'claude') {
    platformKey = process.env.ANTHROPIC_API_KEY || '';
  } else if (defaultProvider === 'groq') {
    platformKey = process.env.GROQ_API_KEY || '';
  }

  if (!platformKey) {
    platformKey = getGeminiApiKey() || '';
  }

  console.log(`[AI Request] Feature: ${featureName} | Provider Selected: ${defaultProvider} (Gohyred Internal)`);

  return {
    allowed: true,
    provider: defaultProvider,
    key: platformKey
  };
}
