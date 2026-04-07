import { PrismaClient } from '../generated/prisma';

const prisma = new PrismaClient();

// In-memory cache for lastResponseId (LLM-specific, not needed in DB)
const responseIdCache = new Map<string, string>();

export const conversationRepository = {
   getLastResponseId(conversationId: string) {
      return responseIdCache.get(conversationId);
   },

   setLastResponseId(conversationId: string, responseId: string) {
      responseIdCache.set(conversationId, responseId);
   },

   async getHistory(conversationId: string) {
      const messages = await prisma.chatMessage.findMany({
         where: { conversationId },
         orderBy: { createdAt: 'asc' },
      });
      return messages.map((m) => ({ content: m.content, role: m.role as 'user' | 'bot' }));
   },

   async appendMessage(conversationId: string, message: { content: string; role: 'user' | 'bot' }) {
      await prisma.chatMessage.create({
         data: {
            conversationId,
            content: message.content,
            role: message.role,
         },
      });
   },

   async upsertConversation(id: string, title: string) {
      await prisma.conversation.upsert({
         where: { id },
         update: {},
         create: { id, title },
      });
   },

   async getAllConversations() {
      return prisma.conversation.findMany({
         orderBy: { updatedAt: 'desc' },
         include: {
            messages: {
               orderBy: { createdAt: 'asc' },
            },
         },
      });
   },

   async deleteConversation(id: string) {
      await prisma.conversation.delete({ where: { id } });
   },

   async renameConversation(id: string, title: string) {
      await prisma.conversation.update({
         where: { id },
         data: { title, updatedAt: new Date() },
      });
   },
};
