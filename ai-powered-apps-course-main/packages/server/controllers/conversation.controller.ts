import type { Request, Response } from 'express';
import { conversationRepository } from '../repositories/conversation.repository';
import z from 'zod';

const createConversationSchema = z.object({
   id: z.string().uuid(),
   title: z.string().min(1).max(200).default('New Chat'),
});

const renameSchema = z.object({
   title: z.string().min(1).max(200),
});

export const conversationController = {
   async getAll(_req: Request, res: Response) {
      const conversations = await conversationRepository.getAllConversations();
      res.json(
         conversations.map((c) => ({
            id: c.id,
            title: c.title,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
            messages: c.messages.map((m) => ({
               content: m.content,
               role: m.role,
            })),
         }))
      );
   },

   async create(req: Request, res: Response) {
      const parse = createConversationSchema.safeParse(req.body);
      if (!parse.success) {
         res.status(400).json(parse.error.format());
         return;
      }
      const { id, title } = parse.data;
      await conversationRepository.upsertConversation(id, title);
      res.status(201).json({ id, title });
   },

   async remove(req: Request, res: Response) {
      const id = req.params['id'] as string;
      try {
         await conversationRepository.deleteConversation(id);
         res.status(204).send();
      } catch {
         res.status(404).json({ error: 'Conversation not found' });
      }
   },

   async rename(req: Request, res: Response) {
      const id = req.params['id'] as string;
      const parse = renameSchema.safeParse(req.body);
      if (!parse.success) {
         res.status(400).json(parse.error.format());
         return;
      }
      try {
         await conversationRepository.renameConversation(id, parse.data.title);
         res.json({ id, title: parse.data.title });
      } catch {
         res.status(404).json({ error: 'Conversation not found' });
      }
   },
};
