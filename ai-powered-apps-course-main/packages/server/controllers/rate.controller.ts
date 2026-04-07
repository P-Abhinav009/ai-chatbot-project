import type { Request, Response } from 'express';
import { rateService } from '../services/rate.service';

export const rateController = {
   async rateInput(req: Request, res: Response) {
      const { input } = req.body;
      const result = await rateService.rateInput(input);
      res.json(result);
   },
};