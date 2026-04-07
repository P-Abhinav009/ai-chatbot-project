import type { Request, Response } from 'express';
import express from 'express';
import { chatController } from './controllers/chat.controller';
import { reviewController } from './controllers/review.controller';
import { rateController } from './controllers/rate.controller';
import { conversationController } from './controllers/conversation.controller';

const router = express.Router();

router.get('/', (req: Request, res: Response) => {
   res.send('Hello World!');
});

router.get('/api/hello', (req: Request, res: Response) => {
   res.json({ message: 'Hello World!' });
});

router.post('/api/chat', chatController.sendMessage);

router.post('/api/rate', rateController.rateInput);

router.get('/api/products/:id/reviews', reviewController.getReviews);
router.post(
   '/api/products/:id/reviews/summarize',
   reviewController.summarizeReviews
);

router.get('/api/conversations', conversationController.getAll);
router.post('/api/conversations', conversationController.create);
router.delete('/api/conversations/:id', conversationController.remove);
router.patch('/api/conversations/:id', conversationController.rename);

export default router;
