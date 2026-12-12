import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleRobotsRequest } from './seo.ts';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  handleRobotsRequest(req, res);
}
