import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

async function readJsonLines(filePath) {
  let content;
  try {
    content = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }

  const rows = [];
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') rows.push(parsed);
    } catch {
      // A malformed line is ignored so one interrupted write cannot break every export.
    }
  }
  return rows;
}

export class JsonlStore {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    this.eventsFile = path.join(this.dataDir, 'events.jsonl');
    this.leadsFile = path.join(this.dataDir, 'leads.jsonl');
  }

  async ensureDir() {
    await mkdir(this.dataDir, { recursive: true, mode: 0o700 });
  }

  async appendEvent(event) {
    await this.ensureDir();
    await appendFile(this.eventsFile, `${JSON.stringify(event)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  async appendLead(lead) {
    await this.ensureDir();
    await appendFile(this.leadsFile, `${JSON.stringify(lead)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  async readEvents() {
    return readJsonLines(this.eventsFile);
  }

  async readLeads() {
    return readJsonLines(this.leadsFile);
  }

  async readAll() {
    const [events, leads] = await Promise.all([this.readEvents(), this.readLeads()]);
    return { events, leads };
  }
}
