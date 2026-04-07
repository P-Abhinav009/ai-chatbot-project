import fs from 'fs';
import path from 'path';
import axios from 'axios';
import template from '../llm/prompts/chatbot.txt';
import {
   DEFAULT_GOOGLE_MODEL,
   DEFAULT_HF_MODEL,
   DEFAULT_OPENAI_MODEL,
   DEFAULT_OLLAMA_MODEL,
   type LLMProvider,
   llmClient,
} from '../llm/client';

const END_MARKER = '[[END_OF_ANSWER]]';
const MAX_RESPONSE_ROUNDS = 6;
const SAFE_TEMPERATURE = 0.2;
const WIKIPEDIA_HEADERS = {
   'User-Agent': 'WonderWorldChatBot/1.0 (educational project)',
};

function isProviderAvailabilityError(error: unknown) {
   const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();

   return (
      message.includes('quota') ||
      message.includes('resource_exhausted') ||
      message.includes('insufficient_quota') ||
      message.includes('429') ||
      message.includes('401') ||
      message.includes('403') ||
      message.includes('unauthorized') ||
      message.includes('forbidden') ||
      message.includes('invalid api key') ||
      message.includes('access denied') ||
      message.includes('not_found') ||
      message.includes('404') ||
      message.includes('unable to connect') ||
      message.includes('connection error') ||
      message.includes('connect econnrefused') ||
      message.includes('econnrefused') ||
      message.includes('network') ||
      message.includes('connection refused') ||
      message.includes('failed to fetch') ||
      message.includes('timeout')
   );
}

function getProviderCandidates(primaryProvider: LLMProvider): LLMProvider[] {
   // User requirement: only Azure OpenAI path should be used.
   // We keep provider type as `openai` because Azure is handled inside llmClient for this provider.
   if (primaryProvider === 'openai') {
      return ['openai'];
   }
   return ['openai'];
}

function getModelByProvider(provider: LLMProvider) {
   if (provider === 'google') {
      return DEFAULT_GOOGLE_MODEL;
   }
   if (provider === 'openai') {
      return DEFAULT_OPENAI_MODEL;
   }
   if (provider === 'huggingface') {
      return DEFAULT_HF_MODEL;
   }

   return DEFAULT_OLLAMA_MODEL;
}

// Comprehensive abbreviation mapping
const ABBREVIATION_MAP: Record<string, string> = {
   // Political positions
   'cm': 'Chief Minister',
   'pm': 'Prime Minister',
   'president': 'President',
   'vp': 'Vice President',
   'sp': 'Speaker',
   'mla': 'Member of Legislative Assembly',
   'dmk': 'Dravida Munnetra Kazhagam',
   'aiadmk': 'All India Anna Dravida Munnetra Kazhagam',
   'bjp': 'Bharatiya Janata Party',
   'congress': 'Indian National Congress',
   'aap': 'Aam Aadmi Party',
   'tdp': 'Telugu Desam Party',
   'ysrcp': 'YSR Congress Party',
   
   // States & regions
   'ap': 'Andhra Pradesh',
   'ts': 'Telangana',
   'tn': 'Tamil Nadu',
   'uk': 'Uttarakhand',
   'up': 'Uttar Pradesh',
   'mp': 'Madhya Pradesh',
   'pb': 'Punjab',
   'hp': 'Himachal Pradesh',
   'jk': 'Jammu & Kashmir',
   'gj': 'Gujarat',
   'rj': 'Rajasthan',
   'ka': 'Karnataka',
   'wb': 'West Bengal',
   'ol': 'Odisha',
   
   // General
   'ipl': 'Indian Premier League',
   'bcci': 'Board of Control for Cricket in India',
   'icc': 'International Cricket Council',
   'ist': 'Indian Standard Time',
   'utc': 'Coordinated Universal Time',
   'gmt': 'Greenwich Mean Time',
};

// Expand abbreviations in text
function expandAbbreviations(prompt: string): string {
   let expanded = prompt;
   
   // Replace abbreviations, being careful with word boundaries
   for (const [abbr, full] of Object.entries(ABBREVIATION_MAP)) {
      const patterns = [
         new RegExp(`\\b${abbr}\\b`, 'gi'),  // Standalone word
         new RegExp(`\\b${abbr}\\s+of\\b`, 'gi'),  // "cm of" → "Chief Minister of"
      ];
      
      for (const pattern of patterns) {
         expanded = expanded.replace(pattern, (match: string) => {
            // Preserve case
            if (match[0] && match[0] === match[0].toUpperCase()) {
               return full.charAt(0).toUpperCase() + full.slice(1);
            }
            return full;
         });
      }
   }
   
   return expanded;
}

// Detect outdated response indicators
function detectOutdatedResponse(response: string): boolean {
   const outdatedPatterns = [
      /knowledge cutoff|trained on data|as of my knowledge|as of my training/i,
      /i don't have access to current|cannot access real-time/i,
      /as of \d{4}|last updated in \d{4}|as of my last/i,
      /may be outdated|might be outdated|could be outdated/i,
      /as far as i know|to the best of my knowledge|i believe|i think/i,
   ];
   
   return outdatedPatterns.some(pattern => pattern.test(response));
}

// Build verification warning
function buildVerificationWarning(queryType: string): string {
   const warnings: Record<string, string> = {
      political: '\n\n⚠️ Note: For current political positions, please verify with official government websites as leadership can change.',
      sports: '\n\n⚠️ Note: For latest sports results and rankings, please check official sports portals as information updates frequently.',
      news: '\n\n⚠️ Note: For breaking news and current events, please check recent news sources for the latest updates.',
      default: '\n\n⚠️ Note: For the most current information, please verify with official or recent sources.',
   };
   
   return (warnings[queryType] ?? warnings['default']) as string;
}

// Detect query type for targeted warnings
function detectQueryType(prompt: string): string {
   const normalized = prompt.toLowerCase();
   
   if (/\b(cm|chief minister|pm|prime minister|president|minister|mla|mp|government|office|position)\b/i.test(normalized)) {
      return 'political';
   }
   if (/\b(winner|won|champion|score|match|winner|result|cricket|ipl|t20|world cup|tournament)\b/i.test(normalized)) {
      return 'sports';
   }
   if (/\b(news|today|latest|current event|breaking|headline|recent)\b/i.test(normalized)) {
      return 'news';
   }
   
   return 'default';
}

function normalizePrompt(prompt: string) {
   return prompt.trim().toLowerCase();
}

function normalizeFreshnessPrompt(prompt: string) {
   return prompt
      .toLowerCase()
      .replace(/\bcheif\b/g, 'chief')
      .replace(/\bminster\b/g, 'minister')
      .replace(/\bdepty\b/g, 'deputy')
      .replace(/\bpradeshh\b/g, 'pradesh')
   .replace(/\bgujarath\b/g, 'gujarat')
   .replace(/\btamilnaadu\b/g, 'tamil nadu')
   .replace(/\btelengana\b/g, 'telangana')
   .replace(/\bworl\s+cup\b/g, 'world cup')
      .trim();
}

function isSummaryPrompt(prompt: string) {
   return /(summarize|summary|recap|brief)/i.test(prompt);
}

function needsFreshData(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   return /\b(current|present|latest|today|now|as\s+of|updated|update|winner|champions?|result|results|news|who\s+is|who\s+are|cm|deputy\s+cm|deputy\s+chief\s+minister|chief\s+minister|pm|prime\s+minister|president|minister|office|political|government|leadership|election|vote|parliament|congress|assembly|match|game|tournament|event|happened|happening|breaking|yesterday|tomorrow|this\s+week|last\s+week|this\s+month|last\s+month|this\s+year|stock|price|rate|covid|virus|weather|forecast|score|playoff|final|winner|loser|defeat|victory)\b/i.test(
      normalized
   );
}

function shouldTryWikipediaFallback(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   return /\b(what|who|where|when|which|how|name|position|leader|head|rank|list|top|best|latest|recent)\b/i.test(normalized) && 
      !/\b(explain|define|describe|mean|mean by|difference between|compare|why|how does|how to|steps|instructions|code|program|function)\b/i.test(normalized);
}

function isRealtimeQuery(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   return /\b(latest|current|today|recent)\b/i.test(normalized);
}

function isDateTimeQuery(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   return /\b(current\s+time|time\s+now|what\s+time|what(?:'s|\s+is)?\s+the\s+time|today'?s\s+date|current\s+date|what\s+date|what(?:'s|\s+is)?\s+the\s+date|date\s+today|day\s+today|what\s+day\s+is\s+it)\b/i.test(
      normalized
   );
}

function getCurrentDateTimeAnswer() {
   const now = new Date();
   const dateText = now.toLocaleDateString('en-IN', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
   });
   const timeText = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZoneName: 'short',
   });

   return `Current server date and time: ${dateText}, ${timeText}.`;
}

function rewriteFreshQuery(prompt: string) {
   const normalized = prompt.toLowerCase();

   if (/(cm|chief minister).*(ap|andhra pradesh)|(ap|andhra pradesh).*(cm|chief minister)/i.test(normalized)) {
      return 'Who is the current Chief Minister of Andhra Pradesh as of April 2026?';
   }

   if (/(pm|prime minister).*(india)|india.*(pm|prime minister)/i.test(normalized)) {
      return 'Who is the current Prime Minister of India as of April 2026?';
   }
   
   if (/cm\s+of/i.test(normalized)) {
      return prompt.replace(/\bcm\b/gi, 'Chief Minister');
   }
   
   if (/pm\s+of/i.test(normalized)) {
      return prompt.replace(/\bpm\b/gi, 'Prime Minister');
   }

   // Expand abbreviations
   let rewritten = expandAbbreviations(prompt);
   
   // Add context for time-sensitive queries
   if (needsFreshData(rewritten) && !rewritten.toLowerCase().includes('april 2026') && !rewritten.toLowerCase().includes('2026')) {
      rewritten += ' (as of April 2026)';
   }

   return rewritten;
}

function buildSafeRealtimePrompt(prompt: string) {
   return `Time-sensitive query detected (latest/current/today/recent). Do not guess if uncertain. State possible uncertainty and ask user to verify with latest official sources.\n\nUser query: ${prompt}`;
}

function toTitleCase(value: string) {
   return value
      .split(/\s+/)
      .filter(Boolean)
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
}

const STATE_ALIASES: Record<string, string> = {
   ap: 'Andhra Pradesh',
   'andhra pradesh': 'Andhra Pradesh',
   ts: 'Telangana',
   tg: 'Telangana',
   telangana: 'Telangana',
   tn: 'Tamil Nadu',
   'tamil nadu': 'Tamil Nadu',
   tamilnadu: 'Tamil Nadu',
   gj: 'Gujarat',
   gujarat: 'Gujarat',
   uk: 'Uttarakhand',
   uttarakhand: 'Uttarakhand',
   up: 'Uttar Pradesh',
   'uttar pradesh': 'Uttar Pradesh',
   mp: 'Madhya Pradesh',
   'madhya pradesh': 'Madhya Pradesh',
   rj: 'Rajasthan',
   rajasthan: 'Rajasthan',
   ka: 'Karnataka',
   karnataka: 'Karnataka',
   wb: 'West Bengal',
   'west bengal': 'West Bengal',
   pb: 'Punjab',
   punjab: 'Punjab',
   hp: 'Himachal Pradesh',
   'himachal pradesh': 'Himachal Pradesh',
   jk: 'Jammu and Kashmir',
   'jammu and kashmir': 'Jammu and Kashmir',
   odisha: 'Odisha',
};

const COUNTRY_ALIASES: Record<string, string> = {
   us: 'United States',
   usa: 'United States',
   'u s': 'United States',
   'u s a': 'United States',
   america: 'United States',
   'united states': 'United States',
   uk: 'United Kingdom',
   'united kingdom': 'United Kingdom',
   england: 'United Kingdom',
   britain: 'United Kingdom',
   'great britain': 'United Kingdom',
   india: 'India',
};

function extractCountryFromPrompt(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   const match = normalized.match(/(?:currency|capital)\s+of\s+([a-z\s&-]+)/i);
   if (!match?.[1]) {
      return null;
   }

   const rawCountry = match[1]
      .replace(/\b(current|currently|today|now|present|as|of|latest|the)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

   if (!rawCountry) {
      return null;
   }

   return COUNTRY_ALIASES[rawCountry] || toTitleCase(rawCountry);
}

async function getCountryFactAnswer(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   const isCurrencyQuery = /\bcurrency\b/i.test(normalized);
   const isCapitalQuery = /\bcapital\b/i.test(normalized);

   if (!isCurrencyQuery && !isCapitalQuery) {
      return null;
   }

   const country = extractCountryFromPrompt(normalized);
   if (!country) {
      return null;
   }

   try {
      const response = await axios.get(`https://restcountries.com/v3.1/name/${encodeURIComponent(country)}`, {
         params: {
            fullText: true,
            fields: 'name,currencies,capital',
         },
         timeout: 8000,
      });

      const record = (response.data as Array<{ name?: { common?: string }; currencies?: Record<string, { name?: string }>; capital?: string[] }>)[0];
      const resolvedName = record?.name?.common || country;

      if (isCurrencyQuery) {
         const currencyEntries = Object.entries(record?.currencies || {});
         const firstCurrency = currencyEntries[0];
         if (!firstCurrency) {
            return null;
         }
         const [code, info] = firstCurrency;
         const currencyName = info?.name || 'Unknown currency';
         return `The currency of ${resolvedName} is ${currencyName} (${code}).`;
      }

      if (isCapitalQuery) {
         const capital = record?.capital?.[0];
         if (!capital) {
            return null;
         }
         return `The capital of ${resolvedName} is ${capital}.`;
      }

      return null;
   } catch {
      return null;
   }
}

function resolveStateName(raw: string) {
   const compact = raw
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\b(current|currently|today|now|present|as|of|latest)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

   if (!compact) {
      return null;
   }

   return STATE_ALIASES[compact] || toTitleCase(compact);
}

function isOfficeHolderQuery(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   return /\b(chief\s+minister|deputy\s+chief\s+minister|prime\s+minister|president|vice\s+president|governor|home\s+minister|finance\s+minister)\b/i.test(
      normalized
   );
}

function getGenericPinnedOfficeTitle(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   const deputyChiefMinisterMatch = normalized.match(/deputy\s+chief\s+minister\s+of\s+([a-z\s&-]+)/i);
   if (deputyChiefMinisterMatch?.[1]) {
      const state = resolveStateName(deputyChiefMinisterMatch[1]);
      if (state) {
         return `Deputy Chief Minister of ${state}`;
      }
   }

   const chiefMinisterMatch = normalized.match(/chief\s+minister\s+of\s+([a-z\s&-]+)/i);
   if (chiefMinisterMatch?.[1]) {
      const state = resolveStateName(chiefMinisterMatch[1]);
      if (state) {
         return `Chief Minister of ${state}`;
      }
   }

   const primeMinisterMatch = normalized.match(/prime\s+minister\s+of\s+([a-z\s&-]+)/i);
   if (primeMinisterMatch?.[1]) {
      const rawCountry = primeMinisterMatch[1]
         .replace(/\b(current|currently|today|now|present|as|of|latest)\b/gi, ' ')
         .replace(/\s+/g, ' ')
         .trim()
         .toLowerCase();
      const country = COUNTRY_ALIASES[rawCountry] || toTitleCase(rawCountry);
      if (country) {
         return `Prime Minister of ${country}`;
      }
   }

   const presidentMatch = normalized.match(/(?:vice\s+)?president\s+of\s+([a-z\s&-]+)/i);
   if (presidentMatch?.[1]) {
      const rawCountry = presidentMatch[1]
         .replace(/\b(current|currently|today|now|present|as|of|latest)\b/gi, ' ')
         .replace(/\s+/g, ' ')
         .trim()
         .toLowerCase();
      const country = COUNTRY_ALIASES[rawCountry] || toTitleCase(rawCountry);
      if (country) {
         return /vice\s+president/i.test(normalized)
            ? `Vice President of ${country}`
            : `President of ${country}`;
      }
   }

   return null;
}

function getRoleFromWikipediaTitle(title: string, prompt: string) {
   const primeMinisterMatch = title.match(/prime minister\s+of\s+([a-z\s&-]+)/i);
   if (primeMinisterMatch?.[1]) {
      return `Prime Minister of ${toTitleCase(primeMinisterMatch[1])}`;
   }

   const presidentMatch = title.match(/president\s+of\s+([a-z\s&-]+)/i);
   if (presidentMatch?.[1]) {
      return `President of ${toTitleCase(presidentMatch[1])}`;
   }

   const vicePresidentMatch = title.match(/vice president\s+of\s+([a-z\s&-]+)/i);
   if (vicePresidentMatch?.[1]) {
      return `Vice President of ${toTitleCase(vicePresidentMatch[1])}`;
   }

   const governorMatch = title.match(/governor\s+of\s+([a-z\s&-]+)/i);
   if (governorMatch?.[1]) {
      return `Governor of ${toTitleCase(governorMatch[1])}`;
   }

   const deputyMatch = title.match(/deputy\s+chief\s+ministers?\s+of\s+([a-z\s&-]+)/i);
   if (deputyMatch?.[1]) {
      return `Deputy Chief Minister of ${toTitleCase(deputyMatch[1])}`;
   }

   const chiefMatch = title.match(/chief\s+ministers?\s+of\s+([a-z\s&-]+)/i);
   if (chiefMatch?.[1]) {
      return `Chief Minister of ${toTitleCase(chiefMatch[1])}`;
   }

   if (/deputy\s+chief\s+minister/i.test(prompt)) {
      return 'Deputy Chief Minister';
   }
   if (/chief\s+minister/i.test(prompt)) {
      return 'Chief Minister';
   }

   return 'Office holder';
}

function getPinnedWikipediaTitle(prompt: string) {
   const normalized = normalizeFreshnessPrompt(prompt);
   const genericPinned = getGenericPinnedOfficeTitle(normalized);
   if (genericPinned) {
      return genericPinned;
   }

   if (/(deputy\s+(cm|chief minister)|dy\s+(cm|chief minister)).*(ap|andhra pradesh)|(ap|andhra pradesh).*(deputy\s+(cm|chief minister)|dy\s+(cm|chief minister))/i.test(normalized)) {
      return 'Deputy Chief Minister of Andhra Pradesh';
   }

   if (/(cm|chief minister).*(ap|andhra pradesh)|(ap|andhra pradesh).*(cm|chief minister)/i.test(normalized)) {
      return 'Chief Minister of Andhra Pradesh';
   }

   if (/(pm|prime minister).*(india)|india.*(pm|prime minister)/i.test(normalized)) {
      return 'Prime Minister of India';
   }

   if (/(who\s+is\s+)?(the\s+)?(us|usa|u\.?s\.?|american?)\s+president|president\s+of\s+(the\s+)?(us|usa|u\.?s\.?|america|united\s+states)/i.test(normalized)) {
      return 'President of the United States';
   }

   if (/(winner|won|champion|result).*(t20|world cup|worldcup).*2026|2026.*(t20|world cup|worldcup).*(winner|won|champion|result)/i.test(normalized)) {
      return "2026 ICC Men's T20 World Cup";
   }

   return null;
}

function isWinnerQuestion(prompt: string) {
   return /\b(winner|won|champion|result)\b/i.test(prompt);
}

const CRICKET_TEAM_CODES: Record<string, string> = {
   AFG: 'Afghanistan',
   AUS: 'Australia',
   BAN: 'Bangladesh',
   ENG: 'England',
   IND: 'India',
   IRE: 'Ireland',
   NZ: 'New Zealand',
   PAK: 'Pakistan',
   SA: 'South Africa',
   SL: 'Sri Lanka',
   WI: 'West Indies',
   ZIM: 'Zimbabwe',
};

function stripWikiMarkup(raw: string) {
   let text = raw;
   text = text.replace(/\{\{[^{}]*\}\}/g, '');
   text = text.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2');
   text = text.replace(/\[\[([^\]]+)\]\]/g, '$1');
   text = text.replace(/<[^>]*>/g, '');
   text = text.replace(/''+/g, '');
   return text.replace(/\s+/g, ' ').trim();
}

function decodeCricketTeam(raw: string) {
   let value = raw.replace(/\{\{cr(?:icon)?\|([^}|]+)(?:\|[^}]*)?\}\}/gi, (_, code: string) =>
      code.trim().toUpperCase()
   );
   value = stripWikiMarkup(value);
   const upper = value.toUpperCase();
   if (CRICKET_TEAM_CODES[upper]) {
      return CRICKET_TEAM_CODES[upper];
   }
   return value;
}

function parseIncumbentFromWikitext(wikitext: string) {
   const incumbentMatch = wikitext.match(/^\|\s*incumbent\s*=\s*(.+)$/mi);
   if (!incumbentMatch?.[1]) {
      return null;
   }

   const incumbent = stripWikiMarkup(incumbentMatch[1]);
   if (!incumbent) {
      return null;
   }

   const sinceMatch = wikitext.match(
      /^\|\s*incumbentsince\s*=\s*\{\{start date\|(?:df=yes\|)?(\d{4})\|(\d{1,2})\|(\d{1,2})/mi
   );

   let incumbentsince: string | null = null;
   if (sinceMatch) {
      const year = Number(sinceMatch[1]);
      const month = Number(sinceMatch[2]);
      const day = Number(sinceMatch[3]);
      const date = new Date(Date.UTC(year, month - 1, day));
      if (!Number.isNaN(date.getTime())) {
         incumbentsince = date.toLocaleDateString('en-GB', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            timeZone: 'UTC',
         });
      }
   }

   return {
      incumbent,
      incumbentsince,
   };
}

function removeSourceAndUrls(text: string) {
   return text
      .replace(/\n?\s*source\s*:\s*https?:\/\/\S+/gi, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
}

function getConciseSummary(text: string) {
   const cleaned = removeSourceAndUrls(text);
   const firstSentence = cleaned.match(/[^.!?]+[.!?]/)?.[0]?.trim();
   return firstSentence || cleaned;
}

async function fetchWikipediaWikitext(title: string, depth = 0): Promise<{ title: string; wikitext: string; pageUrl: string } | null> {
   if (depth > 2) {
      return null;
   }

   try {
      const parseUrl = 'https://en.wikipedia.org/w/api.php';
      const response = await axios.get(parseUrl, {
         params: {
            action: 'parse',
            page: title,
            prop: 'wikitext',
            format: 'json',
            formatversion: 2,
         },
         headers: WIKIPEDIA_HEADERS,
         timeout: 8000,
      });

      const wikitext = response.data?.parse?.wikitext as string | undefined;
      if (!wikitext) {
         return null;
      }

      const redirectMatch = wikitext.match(/^#REDIRECT\s+\[\[(.+?)\]\]/i);
      if (redirectMatch?.[1]) {
         return fetchWikipediaWikitext(redirectMatch[1].trim(), depth + 1);
      }

      const resolvedTitle = (response.data?.parse?.title as string | undefined) || title;
      const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(resolvedTitle.replaceAll(' ', '_'))}`;
      return {
         title: resolvedTitle,
         wikitext,
         pageUrl,
      };
   } catch {
      return null;
   }
}

async function fetchWikipediaSummaryByTitle(title: string) {
   try {
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
      const summaryResponse = await axios.get(summaryUrl, {
         headers: WIKIPEDIA_HEADERS,
         timeout: 8000,
      });

      const extract = summaryResponse.data?.extract as string | undefined;
      const resolvedTitle = summaryResponse.data?.title as string | undefined;
      const pageUrl =
         (summaryResponse.data?.content_urls?.desktop?.page as string | undefined) ||
         `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

      if (!extract || !resolvedTitle) {
         return null;
      }

      return {
         extract,
         title: resolvedTitle,
         pageUrl,
      };
   } catch {
      return null;
   }
}

function isReviewPrompt(prompt: string) {
   return /(review|critique|feedback)/i.test(prompt);
}

function isPreviousQuestionPrompt(prompt: string) {
   return /(previous question|last question|what did i ask|earlier question)/i.test(prompt);
}

function isCountQuestionsPrompt(prompt: string) {
   return /(how many questions|number of questions|count.*questions)/i.test(prompt);
}

function getUserMessages(history: { content: string; role: 'user' | 'bot' }[]) {
   return history.filter((message) => message.role === 'user').map((message) => message.content);
}

function getPreviousQuestion(history: { content: string; role: 'user' | 'bot' }[], prompt: string) {
   const userMessages = getUserMessages(history);
   if (userMessages.length === 0) {
      return null;
   }

   const lastQuestion = userMessages[userMessages.length - 1] || '';
   if (lastQuestion.trim().toLowerCase() === prompt.trim().toLowerCase()) {
      return userMessages.length > 1 ? userMessages[userMessages.length - 2] : null;
   }

   return lastQuestion;
}

function buildLocalFallbackResponse(
   prompt: string,
   history: { content: string; role: 'user' | 'bot' }[]
) {
   const normalizedPrompt = normalizePrompt(prompt);
   const userMessages = getUserMessages(history);

   if (/^(hi|hello|hey|greetings)[!. ]*$/i.test(prompt.trim())) {
      return 'Hello! How can I help you today?';
   }

   if (isPreviousQuestionPrompt(normalizedPrompt)) {
      const previousQuestion = getPreviousQuestion(history, prompt);
      if (previousQuestion) {
         return `Your previous question was: "${previousQuestion}".`;
      }

      return 'I could not find a previous question in this chat yet.';
   }

   if (isCountQuestionsPrompt(normalizedPrompt)) {
      return `You have asked ${userMessages.length} question(s) so far in this chat.`;
   }

   if (isSummaryPrompt(normalizedPrompt)) {
      if (history.length === 0) {
         return 'There is no conversation history to summarize yet.';
      }

      const summary = history
         .slice(-10)
         .map((m) => `${m.role === 'user' ? 'User' : 'Bot'}: ${m.content}`)
         .join('\n');
      return `Conversation summary:\n${summary}`;
   }

   if (isReviewPrompt(normalizedPrompt)) {
      return 'Quick review: your question is clear. For better results, add context, constraints, and expected output format.';
   }

   if (/(exact\s+)?time.*\bist\b|\bist\b.*(time|now|current)/i.test(normalizedPrompt)) {
      return "I cannot fetch the exact live time right now, but IST is UTC+5:30. You can check your clock or device settings for the current time in IST.";
   }

   if (/winner.*(t20|world cup|worldcup).*2026|2026.*(t20|world cup|worldcup).*winner/i.test(normalizedPrompt)) {
      return "I cannot reliably confirm the 2026 T20 World Cup winner in local fallback mode. Please ask again when a live provider is available.";
   }

   if (/(ticket|price|cost|admission|parking)/i.test(normalizedPrompt)) {
      return 'WonderWorld ticket highlights: General Admission is $129, Child is $109, Senior is $99, and Parking is $35/day.';
   }

   if (/(hours|open|close|timing|timings)/i.test(normalizedPrompt)) {
      return 'WonderWorld main park hours are 9:00 AM to 10:00 PM. Waterpark hours are 10:00 AM to 6:00 PM.';
   }

   if (/(ramayana|rama).*story|story.*(ramayana|rama)/i.test(normalizedPrompt)) {
      return 'One famous Ramayana story is Rama and Hanuman crossing to Lanka. After Sita was taken to Lanka, Hanuman leapt across the ocean, found Sita in Ashoka Vatika, gave her Rama\'s ring as proof, and returned with her message. This gave Rama\'s army hope and direction, leading to the bridge to Lanka, the battle with Ravana, and Sita\'s rescue. The story highlights devotion, courage, and loyalty.';
   }

   return 'I am running in local fallback mode because external AI providers are currently unavailable. I can still answer from this chat context and built-in knowledge for many common questions.';
}

async function generateCompleteAnswer(
   provider: LLMProvider,
   instructions: string,
   prompt: string,
   maxTokens: number
) {
   let fullText = '';
   let currentPrompt = `${prompt}\n\nImportant: When your answer is fully complete, append ${END_MARKER} at the end. If the response is cut due to token limits, stop naturally and continue when asked.`;

   for (let i = 0; i < MAX_RESPONSE_ROUNDS; i++) {
      const result = await llmClient.generateText({
         provider,
         model: getModelByProvider(provider),
         instructions,
         prompt: currentPrompt,
         temperature: SAFE_TEMPERATURE,
         maxTokens,
      });

      const text = result.text || '';
      fullText += (fullText ? '\n' : '') + text;

      if (text.includes(END_MARKER)) {
         return {
            id: result.id,
            text: fullText.replaceAll(END_MARKER, '').trim(),
         };
      }

      currentPrompt = `Continue exactly from where the previous response ended. Do not repeat any prior content.\n\nOriginal request:\n${prompt}\n\nContent already generated:\n${fullText}\n\nWhen complete, append ${END_MARKER}.`;
   }

   return {
      id: '',
      text: fullText.trim(),
   };
}

function isMeaningfulAIResponse(text: string) {
   const trimmed = text.trim();
   if (!trimmed) {
      return false;
   }

   if (trimmed.length < 20) {
      return false;
   }

   // Reject obvious non-answer placeholders.
   if (/^(n\/?a|unknown|not available|no response)$/i.test(trimmed)) {
      return false;
   }

   return true;
}

async function getBestResponse(prompt: string, instructions: string) {
   const configuredPrimary = ((process.env.LLM_PROVIDER as LLMProvider) || 'openai');
   const primaryProvider: LLMProvider =
      configuredPrimary === 'google' || configuredPrimary === 'openai' || configuredPrimary === 'huggingface' || configuredPrimary === 'ollama'
         ? configuredPrimary
         : 'openai';

   const providerCandidates = getProviderCandidates(primaryProvider);
   const providerErrors: string[] = [];
   let lastStatusCode: number | undefined;
   let lastDetails: unknown;

   if (providerCandidates.length === 0) {
      const noProviderError = new Error('No AI providers are configured.') as Error & {
         statusCode?: number;
         details?: unknown;
      };
      noProviderError.statusCode = 503;
      noProviderError.details = { providerErrors: ['No configured providers available'] };
      throw noProviderError;
   }

   console.log('Provider attempt order:', providerCandidates);

   for (const provider of providerCandidates) {
      try {
         console.log(`Starting AI request with provider: ${provider}`);

         const response = await generateCompleteAnswer(
            provider,
            instructions,
            prompt,
            provider === 'ollama' ? 2500 : 4000
         );

         if (!isMeaningfulAIResponse(response.text)) {
            const invalidResponseError = `Provider ${provider} returned an empty or low-quality response.`;
            providerErrors.push(invalidResponseError);
            console.warn(invalidResponseError);
            continue;
         }

         console.log(`Provider succeeded: ${provider}`);
         return {
            provider,
            id: response.id,
            text: response.text,
         };
      } catch (error) {
         const message = error instanceof Error ? error.message : String(error);
         const providerError = `${provider}: ${message}`;
         providerErrors.push(providerError);
         const typed = error as { statusCode?: number; details?: unknown };
         if (typeof typed?.statusCode === 'number') {
            lastStatusCode = typed.statusCode;
         }
         if (typed?.details !== undefined) {
            lastDetails = typed.details;
         }
         console.error(`Provider failed: ${provider}`, error);
      }
   }

   const allFailedError = new Error('All AI providers failed.') as Error & {
      statusCode?: number;
      details?: unknown;
   };
   allFailedError.statusCode = lastStatusCode ?? 503;
   allFailedError.details = lastDetails ?? { providerErrors };
   throw allFailedError;
}

async function getWikipediaFreshAnswer(prompt: string) {
   try {
      const pinnedTitle = getPinnedWikipediaTitle(prompt);
      const officeQuery = isOfficeHolderQuery(prompt);
      if (pinnedTitle) {
         const wikitextData = await fetchWikipediaWikitext(pinnedTitle);
         if (wikitextData) {
            if (
               /prime minister\s+of/i.test(wikitextData.title) ||
               /president\s+of/i.test(wikitextData.title) ||
               /vice president\s+of/i.test(wikitextData.title) ||
               /governor\s+of/i.test(wikitextData.title) ||
               /chief\s+ministers?\s+of/i.test(wikitextData.title) ||
               /deputy\s+chief\s+ministers?\s+of/i.test(wikitextData.title)
            ) {
               const parsed = parseIncumbentFromWikitext(wikitextData.wikitext);
               if (parsed?.incumbent) {
                  const role = getRoleFromWikipediaTitle(wikitextData.title, prompt);
                  const sinceText = parsed.incumbentsince ? ` (since ${parsed.incumbentsince})` : '';
                  return `${parsed.incumbent} is the current ${role}${sinceText}.`;
               }
            }

            if (isWinnerQuestion(prompt)) {
               const championsMatch = wikitextData.wikitext.match(/^\|\s*champions\s*=\s*(.+)$/mi);
               const runnerUpMatch = wikitextData.wikitext.match(/^\|\s*runner\s*up\s*=\s*(.+)$/mi);
               if (championsMatch?.[1]) {
                  const champions = decodeCricketTeam(championsMatch[1]);
                  const runnerUp = runnerUpMatch?.[1] ? decodeCricketTeam(runnerUpMatch[1]) : null;
                  return runnerUp
                     ? `${champions} is the winner and ${runnerUp} is the runner-up.`
                     : `${champions} is the winner.`;
               }

               return `Final winner is not clearly confirmed yet for ${wikitextData.title}.`;
            }
         }

         const pinnedSummary = await fetchWikipediaSummaryByTitle(pinnedTitle);
         if (pinnedSummary) {
            if (officeQuery) {
               return null;
            }

            if (isWinnerQuestion(prompt)) {
               const lowerExtract = pinnedSummary.extract.toLowerCase();
               const hasFinalResult =
                  lowerExtract.includes('won by') ||
                  lowerExtract.includes('defeated') ||
                  lowerExtract.includes('beat') ||
                  lowerExtract.includes('winner is') ||
                  lowerExtract.includes('winners were') ||
                  lowerExtract.includes('champions were');

               if (!hasFinalResult) {
                  return `Final winner is not clearly confirmed yet for ${pinnedSummary.title}.`;
               }
            }

            return getConciseSummary(pinnedSummary.extract);
         }
      }

      const searchUrl = 'https://en.wikipedia.org/w/api.php';
      const searchResponse = await axios.get(searchUrl, {
         params: {
            action: 'query',
            list: 'search',
            srsearch: prompt,
            srlimit: 5,
            format: 'json',
            utf8: 1,
         },
         headers: WIKIPEDIA_HEADERS,
         timeout: 8000,
      });

      const results = (searchResponse.data?.query?.search as Array<{ title?: string }> | undefined) || [];

      if (officeQuery) {
         for (const result of results) {
            const candidateTitle = result?.title;
            if (!candidateTitle) {
               continue;
            }

            const candidateWikitext = await fetchWikipediaWikitext(candidateTitle);
            if (!candidateWikitext) {
               continue;
            }

            if (
               /prime minister\s+of/i.test(candidateWikitext.title) ||
               /president\s+of/i.test(candidateWikitext.title) ||
               /vice president\s+of/i.test(candidateWikitext.title) ||
               /governor\s+of/i.test(candidateWikitext.title) ||
               /chief\s+ministers?\s+of/i.test(candidateWikitext.title) ||
               /deputy\s+chief\s+ministers?\s+of/i.test(candidateWikitext.title)
            ) {
               const parsed = parseIncumbentFromWikitext(candidateWikitext.wikitext);
               if (parsed?.incumbent) {
                  const role = getRoleFromWikipediaTitle(candidateWikitext.title, prompt);
                  const sinceText = parsed.incumbentsince ? ` (since ${parsed.incumbentsince})` : '';
                  return `${parsed.incumbent} is the current ${role}${sinceText}.`;
               }
            }
         }

         return null;
      }

      const firstResult = results[0];
      if (!firstResult?.title) {
         return null;
      }

      const summary = await fetchWikipediaSummaryByTitle(firstResult.title);
      if (!summary) {
         return null;
      }

      return getConciseSummary(summary.extract);
   } catch {
      return null;
   }
}


// Read WonderWorld info, but allow for general greeting
const parkInfo = fs.readFileSync(
   path.join(__dirname, '..', 'llm', 'prompts', 'WonderWorld.md'),
   'utf-8'
);
const generalInstructions = 'You are a helpful AI assistant. Greet the user with a general welcome such as "Hello! How can I help you today?" unless the user asks about WonderWorld.';
const qualitySystemPrompt = 'You are a helpful assistant. Provide accurate, clear, and complete answers. If unsure about real-time information, mention it politely instead of guessing.';
const instructions = template.replace('{{parkInfo}}', parkInfo);

console.log('Loaded parkInfo:', parkInfo);
console.log('Generated instructions:', instructions);

type ChatResponse = {
   id: string;
   message: string;
};

// Public interface
export const chatService = {
   async sendMessage(
      prompt: string,
      conversationId: string,
      messages?: { content: string; role: 'user' | 'bot' }[]
   ): Promise<ChatResponse> {
      console.log('sendMessage called with:', { prompt, conversationId, messages });
      const history = messages || [];
      console.log('Using history:', history);

      // Step 1: Expand abbreviations in the original prompt for logging/clarity
      const expandedPrompt = expandAbbreviations(prompt);
      const normalizedFreshPrompt = normalizeFreshnessPrompt(expandedPrompt);
      console.log('Expanded prompt:', expandedPrompt);

      let finalPrompt = prompt;
      let finalInstructions = `${qualitySystemPrompt}\n\n${instructions}`;
      const normalizedPrompt = normalizePrompt(prompt);

      // If this is the first message (no history), use general greeting
      if (history.length === 0 && /^(hi|hello|hey|greetings)[!. ]*$/i.test(prompt.trim())) {
         finalInstructions = generalInstructions;
      }

      if (isCountQuestionsPrompt(normalizedPrompt)) {
         const userQuestions = getUserMessages(history).length;
         return {
            id: '',
            message: `You have asked ${userQuestions} questions so far.`,
         };
      }

      if (isPreviousQuestionPrompt(normalizedPrompt)) {
         const previousQuestion = getPreviousQuestion(history, prompt);

         return {
            id: '',
            message: previousQuestion
               ? `Your previous question was: "${previousQuestion}".`
               : 'I could not find a previous question in this chat yet.',
         };
      }

      if (isSummaryPrompt(normalizedPrompt)) {
         const conversationText = history.map(m => `${m.role}: ${m.content}`).join('\n');
         finalPrompt = `Summarize the following conversation clearly. Include key questions and conclusions:\n${conversationText}`;
         finalInstructions = 'You are a helpful AI assistant. Provide a concise, useful summary of the conversation.';
      } else if (isReviewPrompt(normalizedPrompt)) {
         finalPrompt = `Please review the following content constructively. Point out strengths, weaknesses, and suggestions for improvement:\n${prompt}`;
         finalInstructions = 'You are a helpful AI assistant. Provide a constructive, detailed review of the content.';
      } else {
         if (isDateTimeQuery(normalizedFreshPrompt)) {
            return {
               id: '',
               message: getCurrentDateTimeAnswer(),
            };
         }

         // Step 2: Rewrite fresh data queries for better results
         const requiresFreshData = needsFreshData(normalizedFreshPrompt);
         let processedPrompt = requiresFreshData ? rewriteFreshQuery(expandedPrompt) : expandedPrompt;
         
         if (history.length > 0) {
            const conversationText = history.map(m => `${m.role}: ${m.content}`).join('\n');
            finalPrompt = `Conversation history:\n${conversationText}\n\nCurrent question: ${processedPrompt}`;
         } else {
            finalPrompt = processedPrompt;
         }
      }

      const requiresFreshData = needsFreshData(normalizedFreshPrompt);
      const isTimeSensitive = isRealtimeQuery(normalizedFreshPrompt);
      const queryType = detectQueryType(prompt);

      if (requiresFreshData) {
         finalInstructions = `${finalInstructions}\n\nFor current-affairs style questions, do not guess or invent facts. If you are not fully sure, clearly say you cannot verify the latest value and suggest checking an official source.`;
      }

      if (isTimeSensitive) {
         finalPrompt = buildSafeRealtimePrompt(finalPrompt);
         finalInstructions = `${finalInstructions}\n\nThis query asks for latest/current information. Avoid confident outdated claims. If uncertain, explicitly mention uncertainty and advise verification from latest official sources.`;
      }

      if (requiresFreshData || isTimeSensitive) {
         const countryFactAnswer = await getCountryFactAnswer(normalizedFreshPrompt);
         if (countryFactAnswer) {
            return {
               id: '',
               message: countryFactAnswer,
            };
         }

         const wikiAnswer = await getWikipediaFreshAnswer(normalizedFreshPrompt);
         if (wikiAnswer) {
            return {
               id: '',
               message: wikiAnswer,
            };
         }

         if (isOfficeHolderQuery(normalizedFreshPrompt)) {
            return {
               id: '',
               message: 'I could not verify the current office-holder from a reliable live source for this query. Please ask with country/state name (for example: "Who is the President of the United States?") so I can fetch the exact current result.',
            };
         }
      }

      if (shouldTryWikipediaFallback(normalizedFreshPrompt)) {
         const countryFactAnswer = await getCountryFactAnswer(normalizedFreshPrompt);
         if (countryFactAnswer) {
            return {
               id: '',
               message: countryFactAnswer,
            };
         }

         const fallbackWikiAnswer = await getWikipediaFreshAnswer(normalizedFreshPrompt);
         if (fallbackWikiAnswer) {
            return {
               id: '',
               message: fallbackWikiAnswer,
            };
         }
      }

      try {
         const best = await getBestResponse(finalPrompt, finalInstructions);

         // Step 3: Post-processing - Detect outdated responses
         let finalMessage = best.text;
         if (requiresFreshData) {
            const isOutdated = detectOutdatedResponse(best.text);
            if (isOutdated) {
               console.log('Outdated response detected. Appending verification note.');
               finalMessage += buildVerificationWarning(queryType);
            }
         }

         return {
            id: best.id,
            message: finalMessage,
         };
      } catch (error) {
         const errorMessage = error instanceof Error ? error.message : String(error);
         const statusCode = (error as { statusCode?: number } | undefined)?.statusCode;
         const details = (error as { details?: unknown } | undefined)?.details;

         const wrapped = new Error(`Failed to generate response from all providers: ${errorMessage}`) as Error & {
            statusCode?: number;
            details?: unknown;
         };
         wrapped.statusCode = statusCode ?? 503;
         wrapped.details = details ?? { providerErrors: [errorMessage] };
         throw wrapped;
      }
   },
};
