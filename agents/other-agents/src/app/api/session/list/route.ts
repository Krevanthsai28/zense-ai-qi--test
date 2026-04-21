import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';

export async function GET() {
  try {
    const sessionsDir = path.join(process.cwd(), 'src', 'data', 'sessions');
    
    let files: string[] = [];
    try {
      files = await fs.readdir(sessionsDir);
    } catch {
      return NextResponse.json([]);
    }

    const sessions = await Promise.all(
      files
        .filter(file => file.endsWith('.json'))
        .map(async (file) => {
          try {
            const filePath = path.join(sessionsDir, file);
            const content = await fs.readFile(filePath, 'utf-8');
            const session = JSON.parse(content);
            
            return {
              id: session.sessionId || file.replace('.json', ''),
              createdAt: session.createdAt || new Date().toISOString(),
              phase1Status: session.phase1Status || 'not-started',
              phase2Status: session.phase2Status || 'not-started',
              phase3Status: session.phase3Status || 'not-started',
              hasRequirements: !!(session.requirements || session.phase1Output),
              hasTestCases: !!(session.testCases || session.phase2Output)
            };
          } catch (error) {
            console.error(`Error reading session file ${file}:`, error);
            return null;
          }
        })
    );

    return NextResponse.json(sessions.filter(session => session !== null));
  } catch (error) {
    console.error('Error listing sessions:', error);
    return NextResponse.json({ error: 'Failed to list sessions' }, { status: 500 });
  }
}