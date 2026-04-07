import axios from 'axios';
import summarizePrompt from '../llm/prompts/summarize-reviews.txt';

export const DEFAULT_GOOGLE_MODEL = 'gemini-2.0-flash';
export const DEFAULT_OPENAI_MODEL = 'gpt-4.1-mini';
export const DEFAULT_HF_MODEL = process.env.HF_MODEL || 'Qwen/Qwen2.5-7B-Instruct';
export const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';
export const DEFAULT_AZURE_API_VERSION = process.env.AZURE_OPENAI_API_VERSION || '2024-02-15-preview';

const azureEndpoint = process.env.AZURE_OPENAI_ENDPOINT?.replace(/\/+$/, '');
const azureDeployment = process.env.AZURE_OPENAI_DEPLOYMENT_NAME || process.env.AZURE_OPENAI_DEPLOYMENT;
const azureApiKey = process.env.AZURE_OPENAI_API_KEY;

function isAzureOpenAIConfigured() {
   return Boolean(azureEndpoint && azureDeployment && azureApiKey);
}

function buildAzureError(status?: number, data?: unknown, message?: string) {
   const err = new Error(message || 'Azure OpenAI request failed.');
   (err as Error & { statusCode?: number; details?: unknown; isAzureError?: boolean }).statusCode = status;
   (err as Error & { statusCode?: number; details?: unknown; isAzureError?: boolean }).details = data;
   (err as Error & { statusCode?: number; details?: unknown; isAzureError?: boolean }).isAzureError = true;
   return err;
}

function isRetryableAzureError(status?: number, code?: string) {
   if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
      return true;
   }
   if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ENOTFOUND' || code === 'ECONNRESET') {
      return true;
   }
   return false;
}

async function sleep(ms: number) {
   await new Promise((resolve) => setTimeout(resolve, ms));
}

export type LLMProvider = 'openai' | 'google' | 'huggingface' | 'ollama';

type GenerateTextOptions = {
   model?: string;
   prompt: string;
   instructions?: string;
   temperature?: number;
   maxTokens?: number;
   previousResponseId?: string;
   provider?: LLMProvider;
};

type GenerateTextResult = {
   id: string;
   text: string;
};

export const llmClient = {
   async generateText({
      model = DEFAULT_OPENAI_MODEL,
      prompt,
      instructions,
      temperature = 0.2,
      maxTokens = 300,
   }: GenerateTextOptions): Promise<GenerateTextResult> {
      if (!isAzureOpenAIConfigured()) {
         throw new Error('Azure OpenAI is required, but Azure configuration is missing or invalid.');
      }

      const url = `${azureEndpoint}/openai/deployments/${azureDeployment}/chat/completions?api-version=${DEFAULT_AZURE_API_VERSION}`;
      const maxAttempts = 3;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
         try {
            const response = await axios.post(
               url,
               {
                  messages: [
                     ...(instructions ? [{ role: 'system' as const, content: instructions }] : []),
                     { role: 'user' as const, content: prompt },
                  ],
                  temperature,
                  max_tokens: maxTokens,
               },
               {
                  headers: {
                     'api-key': azureApiKey,
                     'Content-Type': 'application/json',
                  },
                  timeout: 45000,
               }
            );

            const text = response.data?.choices?.[0]?.message?.content || '';
            return {
               id: response.data?.id || '',
               text,
            };
         } catch (error: unknown) {
            if (axios.isAxiosError(error)) {
               const status = error.response?.status;
               const data = error.response?.data;
               const code = error.code;

               if (isRetryableAzureError(status, code) && attempt < maxAttempts) {
                  await sleep(400 * attempt);
                  continue;
               }

               if (status === 401) {
                  throw buildAzureError(401, data, 'Azure authentication failed (401). Check AZURE_OPENAI_API_KEY.');
               }
               if (status === 400) {
                  const azureCode =
                     typeof data === 'object' && data && 'error' in data
                        ? (data as { error?: { code?: string } }).error?.code
                        : undefined;
                  if (azureCode === 'content_filter') {
                     throw buildAzureError(400, data, 'Azure content filter blocked the request (400 content_filter).');
                  }
                  throw buildAzureError(400, data, 'Azure bad request (400). Check payload and prompt format.');
               }
               if (status === 404) {
                  throw buildAzureError(
                     404,
                     data,
                     'Azure deployment not found (404). Check AZURE_OPENAI_DEPLOYMENT_NAME and endpoint.'
                  );
               }
               if (status === 429) {
                  throw buildAzureError(429, data, 'Azure rate limit exceeded (429).');
               }
               if (status === 503) {
                  throw buildAzureError(503, data, 'Azure service unavailable (503).');
               }

               throw buildAzureError(status, data, `Azure OpenAI error${status ? ` (${status})` : ''}: ${error.message}`);
            }

            if (attempt < maxAttempts) {
               await sleep(400 * attempt);
               continue;
            }

            throw buildAzureError(undefined, undefined, `Azure OpenAI request failed: ${String(error)}`);
         }
      }

      throw buildAzureError(503, undefined, 'Azure request failed after retries.');
   },

   async summarizeReviews(reviews: string) {
      const result = await this.generateText({
         model: DEFAULT_OPENAI_MODEL,
         prompt: reviews,
         instructions: summarizePrompt,
         provider: 'openai',
      });
      return result.text;
   },
};
