import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleGdriveMediaRequest } from './gdrive-audio.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleGdriveMediaRequest(req, res, undefined, 'video');
}
