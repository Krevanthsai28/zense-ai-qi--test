import { promises as fs } from 'fs';
import { join } from 'path';
import { watch } from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { Session } from '@/types';
import { getAgentById } from '@/agents/registry';

// Storage configuration
const STORAGE_DIR = join(process.cwd(), 'src', 'data', 'sessions');

// Ensure storage directory exists
export async function ensureStorageDir(): Promise<void> {
  try {
    await fs.mkdir(STORAGE_DIR, { recursive: true });
  } catch (error) {
    console.error('Failed to create storage directory:', error);
  }
}

// Create a new session
export async function createSession(name: string, userStories: string[]): Promise<Session> {
  await ensureStorageDir();
  
  const session: Session = {
    id: uuidv4(),
    name,
    created: new Date(),
    currentPhase: 1,
    status: 'input',
    input: { userStories },
    phases: {
      phase1: null,
      phase2: null,
      phase3: null,
    },
  };

  await saveSession(session);
  return session;
}

// Save session to file
export async function saveSession(session: Session): Promise<void> {
  await ensureStorageDir();
  const filePath = join(STORAGE_DIR, `${session.id}.json`);
  
  try {
    await fs.writeFile(filePath, JSON.stringify(session, null, 2), 'utf-8');
  } catch (error) {
    console.error('Failed to save session:', error);
    throw new Error('Failed to save session');
  }
}

// Load session from file
export async function loadSession(sessionId: string): Promise<Session | null> {
  const filePath = join(STORAGE_DIR, `${sessionId}.json`);
  
  try {
    const data = await fs.readFile(filePath, 'utf-8');
    const session = JSON.parse(data) as Session;
    
    // Convert date strings back to Date objects
    session.created = new Date(session.created);
    if (session.phases.phase1?.startTime) {
      session.phases.phase1.startTime = new Date(session.phases.phase1.startTime);
    }
    if (session.phases.phase1?.endTime) {
      session.phases.phase1.endTime = new Date(session.phases.phase1.endTime);
    }
    if (session.phases.phase2?.startTime) {
      session.phases.phase2.startTime = new Date(session.phases.phase2.startTime);
    }
    if (session.phases.phase2?.endTime) {
      session.phases.phase2.endTime = new Date(session.phases.phase2.endTime);
    }
    if (session.phases.phase3?.startTime) {
      session.phases.phase3.startTime = new Date(session.phases.phase3.startTime);
    }
    if (session.phases.phase3?.endTime) {
      session.phases.phase3.endTime = new Date(session.phases.phase3.endTime);
    }
    
    return session;
  } catch (error) {
    console.error('Failed to load session:', error);
    return null;
  }
}

// List all sessions
export async function listSessions(): Promise<Session[]> {
  await ensureStorageDir();
  
  try {
    const files = await fs.readdir(STORAGE_DIR);
    const sessionFiles = files.filter(file => file.endsWith('.json'));
    
    const sessions: Session[] = [];
    for (const file of sessionFiles) {
      const sessionId = file.replace('.json', '');
      const session = await loadSession(sessionId);
      if (session) {
        sessions.push(session);
      }
    }
    
    // Sort by creation date (newest first)
    return sessions.sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime());
  } catch (error) {
    console.error('Failed to list sessions:', error);
    return [];
  }
}

// Delete session
export async function deleteSession(sessionId: string): Promise<boolean> {
  const filePath = join(STORAGE_DIR, `${sessionId}.json`);
  
  try {
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    console.error('Failed to delete session:', error);
    return false;
  }
}

// Export session data as ZIP (for download)
export async function exportSession(sessionId: string): Promise<Buffer | null> {
  const session = await loadSession(sessionId);
  if (!session) return null;

  // For now, return JSON data as buffer
  // In a full implementation, you might use a ZIP library
  const jsonData = JSON.stringify(session, null, 2);
  return Buffer.from(jsonData, 'utf-8');
}

// Simple event bus for agent output folder changes
type OutputChangeEvent = {
  agentId: number;
  changedFiles: string[];
  timestamp: string;
};

type OutputChangeCallback = (event: OutputChangeEvent) => void;

const watchers: Map<number, { close: () => void }> = new Map();

export function watchAgentOutput(agentId: number, callback: OutputChangeCallback): boolean {
  const agent = getAgentById(agentId);
  if (!agent) return false;

  // Avoid duplicate watchers
  if (watchers.has(agentId)) return true;

  const dir = agent.outputFolder;
  let changed = new Set<string>();
  let debounceTimer: NodeJS.Timeout | null = null;

  try {
    const w = watch(dir, { persistent: true }, (eventType, filename) => {
      if (!filename) return;
      changed.add(filename);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const files = Array.from(changed);
        changed.clear();
        callback({ agentId, changedFiles: files, timestamp: new Date().toISOString() });
      }, 300);
    });

    watchers.set(agentId, { close: () => w.close() });
    return true;
  } catch (error) {
    console.error(`Failed to watch agent ${agentId} output folder:`, error);
    return false;
  }
}

export function unwatchAgentOutput(agentId: number): void {
  const w = watchers.get(agentId);
  if (w) {
    try { w.close(); } catch {}
    watchers.delete(agentId);
  }
}

export function unwatchAllOutputs(): void {
  watchers.forEach((w, agentId) => {
    try { w.close(); } catch {}
    watchers.delete(agentId);
  });
}