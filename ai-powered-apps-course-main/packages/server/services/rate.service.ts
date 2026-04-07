function tokenize(input: string) {
   return input
      .toLowerCase()
      .replace(/[^a-z0-9\s?'.,-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
}

function getQualitySignals(input: string) {
   const trimmed = input.trim();
   const tokens = tokenize(trimmed);
   const alphaTokens = tokens.filter((t) => /[a-z]/.test(t));

   const shortOrEmpty = trimmed.length < 3;
   const mostlySymbols = trimmed.length > 0 && /[a-z0-9]/i.test(trimmed) === false;
   const repeatedChars = /(.)\1{4,}/i.test(trimmed);
   const gibberishLike = /\b([a-z]{2,4}\s+){2,}[a-z]{2,4}\b/i.test(trimmed) &&
      !/\b(what|who|why|how|where|when|which|is|are|the|a|an|please|can|could|would|should|tell|show|give|help|explain)\b/i.test(trimmed);

   const meaningfulQuestionCue = /\b(what|who|why|how|where|when|which|can|could|would|should|is|are|do|does|did|explain|tell|show|give|help)\b/i.test(trimmed);
   const hasQuestionMark = trimmed.includes('?');
   const enoughWords = tokens.length >= 3;

   const likelyTypos = alphaTokens.filter((t) => t.length >= 6 && !/[aeiou]/i.test(t)).length;
   const typoRatio = alphaTokens.length ? likelyTypos / alphaTokens.length : 0;

   return {
      shortOrEmpty,
      mostlySymbols,
      repeatedChars,
      gibberishLike,
      meaningfulQuestionCue,
      hasQuestionMark,
      enoughWords,
      typoRatio,
      tokenCount: tokens.length,
   };
}

function scoreInput(input: string) {
   const s = getQualitySignals(input);

   if (s.shortOrEmpty || s.mostlySymbols) {
      return { rating: 1, feedback: 'Input is too short or not meaningful. Please ask a clear question.' };
   }

   if (s.repeatedChars || s.gibberishLike) {
      return { rating: 1, feedback: 'Input appears unclear or gibberish. Please rewrite with meaningful words.' };
   }

   let score = 3;

   if (s.enoughWords) score += 1;
   if (s.meaningfulQuestionCue || s.hasQuestionMark) score += 1;

   if (s.typoRatio > 0.45) score -= 2;
   else if (s.typoRatio > 0.25) score -= 1;

   if (s.tokenCount < 3) score -= 1;

   if (score < 1) score = 1;
   if (score > 5) score = 5;

   let feedback = 'The input is understandable and useful.';
   if (score <= 2) {
      feedback = 'The input lacks clarity or has heavy spelling/noise issues. Please rephrase clearly.';
   } else if (score === 3) {
      feedback = 'The input is partially clear but needs more context for a better response.';
   } else if (score === 4) {
      feedback = 'The input is clear and mostly well-formed; adding a little detail can improve results.';
   } else if (score === 5) {
      feedback = 'The input is clear, meaningful, and well-phrased.';
   }

   return { rating: score, feedback };
}

export const rateService = {
   async rateInput(input: string) {
      return scoreInput(input);
   },
};