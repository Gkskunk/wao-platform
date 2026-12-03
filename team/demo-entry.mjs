import { WorkerEntrypoint } from 'cloudflare:workers';
import { directory } from './participation.mjs';

export { default } from './demo-worker.mjs';

export class TeamDirectory extends WorkerEntrypoint {
  async listPublished() {
    const sites = await directory(this.env.TEAM_DB, 'https://wao-platform-demo.kerr-greg.workers.dev');
    return { sites };
  }
}
