import { AIProviderConfig } from "./ai-provider";

export function isProviderOrNetworkError(error: any): boolean {
  if (!error) return false;

  const status = typeof error.status === 'number' ? error.status : extractHttpStatus(error.message);

  if (typeof status === 'number') {
    if (status === 429) return true;
    if (status >= 500 && status <= 599) return true;
    if (status === 408) return true;
    if (status >= 400 && status < 500) return false;
  }

  const msg = (error.message || String(error)).toLowerCase();
  const name = (error.name || '').toLowerCase();
  const code = (error.code || '').toLowerCase();

  if (
    name === 'fetcherror' ||
    msg.includes('fetch failed') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('timeout') ||
    msg.includes('socket hang up') ||
    msg.includes('service unavailable') ||
    msg.includes('overloaded') ||
    code === 'econnreset' ||
    code === 'etimedout'
  ) {
    return true;
  }

  return false;
}

function extractHttpStatus(message?: string): number | null {
  if (!message || typeof message !== 'string') return null;
  const match = message.match(/(?:status|error)[:\s]+(\d{3})/i) || message.match(/\b(\d{3})\b/);
  if (match) {
    const code = parseInt(match[1], 10);
    if (code >= 100 && code <= 599) return code;
  }
  return null;
}

export async function generateAIJson<T>(prompt: string, config: AIProviderConfig): Promise<T> {
  const { provider, key } = config;

  if (!key) {
    throw new Error(`[AI Client] No API key provided for ${provider}`);
  }

  try {
    let rawJsonText = "";

    if (provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });

      if (!response.ok) {
        const err: any = new Error(`Gemini API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } 
    
    else if (provider === "openai") {
      const url = "https://api.openai.com/v1/chat/completions";
      // Explicitly tell OpenAI to return JSON
      const systemPrompt = "You are a helpful AI assistant. You must output ONLY valid JSON. No markdown fences, no explanations.";
      
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${key}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt }
          ]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`OpenAI API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      rawJsonText = data.choices?.[0]?.message?.content ?? "";
    } 
    
    else if (provider === "claude") {
      const url = "https://api.anthropic.com/v1/messages";
      const systemPrompt = "You must output ONLY valid JSON. No markdown fences, no explanations. Start directly with {";
      
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: "claude-3-haiku-20240307",
          max_tokens: 4000,
          system: systemPrompt,
          messages: [
            { role: "user", content: prompt },
            { role: "assistant", content: "{" }
          ]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`Claude API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      // Because we prefilled '{', Claude's response starts immediately after '{'.
      // So we must prepend '{' back to the raw text to make it valid JSON.
      const text = data.content?.[0]?.text ?? "";
      rawJsonText = "{" + text;
    } 

    else if (provider === "groq") {
      const url = "https://api.groq.com/openai/v1/chat/completions";
      const systemPrompt = "You are a helpful AI assistant. You must output ONLY valid JSON. No markdown fences, no explanations.";

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${key}`
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt }
          ]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`Groq API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      rawJsonText = data.choices?.[0]?.message?.content ?? "";
    }
    
    else {
      throw new Error(`[AI Client] Unsupported provider: ${provider}`);
    }

    if (!rawJsonText) {
      throw new Error(`[AI Client] Empty response from ${provider}`);
    }

    // Clean up potential markdown formatting if the model ignored instructions
    rawJsonText = rawJsonText.trim();
    if (rawJsonText.startsWith("```json")) {
      rawJsonText = rawJsonText.replace(/^```json\n/, "").replace(/\n```$/, "");
    } else if (rawJsonText.startsWith("```")) {
      rawJsonText = rawJsonText.replace(/^```\n/, "").replace(/\n```$/, "");
    }

    return JSON.parse(rawJsonText) as T;
  } catch (error: any) {
    console.error(`[AI Client] Error generating JSON with ${provider}:`, error);
    throw error;
  }
}

export async function generateAISimpleText(prompt: string, config: AIProviderConfig): Promise<string> {
  const { provider, key } = config;

  if (!key) {
    throw new Error(`[AI Client] No API key provided for ${provider}`);
  }

  try {
    let outputText = "";

    if (provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`Gemini API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      outputText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } 
    
    else if (provider === "openai") {
      const url = "https://api.openai.com/v1/chat/completions";
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${key}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "user", content: prompt }
          ]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`OpenAI API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      outputText = data.choices?.[0]?.message?.content ?? "";
    } 
    
    else if (provider === "claude") {
      const url = "https://api.anthropic.com/v1/messages";
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: "claude-3-haiku-20240307",
          max_tokens: 4000,
          messages: [
            { role: "user", content: prompt }
          ]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`Claude API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      outputText = data.content?.[0]?.text ?? "";
    } 

    else if (provider === "groq") {
      const url = "https://api.groq.com/openai/v1/chat/completions";
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${key}`
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            { role: "user", content: prompt }
          ]
        })
      });

      if (!response.ok) {
        const err: any = new Error(`Groq API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      outputText = data.choices?.[0]?.message?.content ?? "";
    }
    
    else {
      throw new Error(`[AI Client] Unsupported provider: ${provider}`);
    }

    return outputText.trim();
  } catch (error: any) {
    console.error(`[AI Client] Error generating text with ${provider}:`, error);
    throw error;
  }
}

export async function generateAIMultimodalText(
  prompt: string,
  inlineData: { mimeType: string; data: string },
  config: AIProviderConfig
): Promise<string> {
  const { provider, key } = config;

  if (!key) {
    throw new Error(`[AI Client] No API key provided for ${provider}`);
  }

  try {
    let outputText = "";

    if (provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType: inlineData.mimeType,
                    data: inlineData.data,
                  },
                },
                { text: prompt },
              ],
            },
          ],
        }),
      });

      if (!response.ok) {
        const err: any = new Error(`Gemini API error: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const data = await response.json();
      outputText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } else {
      throw new Error(`[AI Client] Multimodal input is currently only supported for gemini provider`);
    }

    return outputText.trim();
  } catch (error: any) {
    console.error(`[AI Client] Error generating multimodal text with ${provider}:`, error?.message || error);
    throw error;
  }
}



