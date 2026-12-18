import { authMode, requireAuth } from '@/lib/server/auth';
import { storageConfigured } from '@/lib/server/store';

export async function GET(req: Request) {
  const mode = authMode();
  const denied = await requireAuth(req);
  return Response.json({
    auth: mode,
    signedIn: !denied,
    storage: storageConfigured() ? 'cloud' : 'local',
  });
}
