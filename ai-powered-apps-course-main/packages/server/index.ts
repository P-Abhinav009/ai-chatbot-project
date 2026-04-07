import dotenv from 'dotenv';
import express from 'express';
import router from './routes';

dotenv.config();
import 'dotenv/config';

function maskSecret(value?: string) {
   if (!value) return 'missing';
   const trimmed = value.trim();
   if (trimmed.length <= 8) return 'set';
   return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

const azureEndpoint = process.env.AZURE_OPENAI_ENDPOINT?.trim();
const azureDeploymentName =
   process.env.AZURE_OPENAI_DEPLOYMENT_NAME?.trim() || process.env.AZURE_OPENAI_DEPLOYMENT?.trim();
const azureApiKey = process.env.AZURE_OPENAI_API_KEY?.trim();

if (azureDeploymentName && !process.env.AZURE_OPENAI_DEPLOYMENT_NAME) {
   process.env.AZURE_OPENAI_DEPLOYMENT_NAME = azureDeploymentName;
}
if (azureDeploymentName && !process.env.AZURE_OPENAI_DEPLOYMENT) {
   process.env.AZURE_OPENAI_DEPLOYMENT = azureDeploymentName;
}

const hasAzure = Boolean(azureEndpoint && azureDeploymentName && azureApiKey);
const hasGoogle = Boolean(process.env.GOOGLE_API_KEY);
const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
const hasHuggingFace = Boolean(process.env.HF_TOKEN);
const hasOllama = Boolean(process.env.OLLAMA_MODEL);

console.log('LLM configuration summary:');
console.log({
   LLM_PROVIDER: process.env.LLM_PROVIDER || 'openai',
   azure: {
      endpoint: azureEndpoint || 'missing',
      deploymentName: azureDeploymentName || 'missing',
      apiKey: maskSecret(azureApiKey),
      apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-02-15-preview',
      configured: hasAzure,
   },
   googleConfigured: hasGoogle,
   openAIConfigured: hasOpenAI,
   huggingFaceConfigured: hasHuggingFace,
   ollamaConfigured: hasOllama,
});

if (azureEndpoint && !/^https:\/\/[a-z0-9-]+\.openai\.azure\.com\/?$/i.test(azureEndpoint)) {
   console.error(
      `FATAL: AZURE_OPENAI_ENDPOINT is invalid: "${azureEndpoint}". Expected format: https://<resource>.openai.azure.com/`
   );
   process.exit(1);
}

if (!process.env.DATABASE_URL) {
   console.error('FATAL: DATABASE_URL is not set in the environment variables.');
   process.exit(1);
}

if (!hasAzure && !hasGoogle && !hasOpenAI && !hasHuggingFace && !hasOllama) {
   console.error('FATAL: No AI providers are configured. Set at least one provider key/environment.');
   process.exit(1);
}

const app = express();
app.use(express.json());
app.use(router);

const port = process.env.PORT || 3000;

app.listen(port, () => {
   console.log(`Server is running on http://localhost:${port}`);
   console.log('LLM mode: Dynamic multi-provider failover');
});
