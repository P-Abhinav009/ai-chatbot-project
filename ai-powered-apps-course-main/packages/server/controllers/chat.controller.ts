import type { Request, Response } from 'express';
import { chatService } from '../services/chat.service';
import { conversationRepository } from '../repositories/conversation.repository';
import z from 'zod';

// Implementation detail
const chatSchema = z.object({
   prompt: z
      .string()
      .trim()
      .min(1, 'Prompt is required.')
      .max(4000, 'Prompt is too long (max 4000 characters)'),
   conversationId: z.string().uuid(),
   conversationTitle: z.string().max(200).optional(),
   messages: z.array(z.object({
      content: z.string(),
      role: z.enum(['user', 'bot']),
   })).optional(),
});

// Public interface
export const chatController = {
   async sendMessage(req: Request, res: Response) {
      console.log('Received request in sendMessage with body:', req.body);
      const parseResult = chatSchema.safeParse(req.body);
      if (!parseResult.success) {
         console.error('Validation failed:', parseResult.error.format());
         res.status(400).json(parseResult.error.format());
         return;
      }

      try {
         const { prompt, conversationId, conversationTitle, messages } = parseResult.data;

         // Ensure conversation exists in DB
         const title = conversationTitle || prompt.slice(0, 40) + (prompt.length > 40 ? '...' : '');
         await conversationRepository.upsertConversation(conversationId, title);

         // Persist the user message
         await conversationRepository.appendMessage(conversationId, { content: prompt, role: 'user' });

         console.log('Calling chatService.sendMessage with:', { prompt, conversationId, messages });
         const response = await chatService.sendMessage(prompt, conversationId, messages);
         console.log('chatService.sendMessage response:', response);

         // Persist the bot response
         await conversationRepository.appendMessage(conversationId, { content: response.message, role: 'bot' });

         res.json({ message: response.message });
      } catch (error) {
         const typedError = error as Error & {
            statusCode?: number;
            details?: unknown;
         };

         const message = typedError?.message || String(error);
         const statusCode = typedError?.statusCode ?? 500;
         const details = typedError?.details || message;

         if (statusCode === 429 || statusCode === 503) {
            console.error('All AI providers failed.', { details });
            res.json({
               message:
                  'Azure OpenAI is temporarily busy. Please try again in a few seconds.',
            });
            return;
         }

         if (statusCode === 400) {
            res.json({
               message:
                  'I could not process that request safely. Please rephrase and try again.',
            });
            return;
         }

         console.error('Unexpected error in sendMessage:', error);
         res.status(500).json({
            error: 'Internal server error',
            details: message,
         });
      }
   },
};
