import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleSitemapRequest } from './seo.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleSitemapRequest(req, res);
}
