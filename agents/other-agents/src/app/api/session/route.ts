import { NextRequest, NextResponse } from 'next/server';
import { createSession, loadSession, saveSession } from '@/infrastructure/storage/sessionStore';
import { Session } from '@/types';

export async function POST(request: NextRequest) {
  try {
    const { sessionId, name, userStories } = await request.json();

    if (!name || !userStories || !Array.isArray(userStories) || userStories.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Name and user stories are required' },
        { status: 400 }
      );
    }

    let session: Session;

    if (sessionId) {
      // Update existing session
      const existingSession = await loadSession(sessionId);
      if (!existingSession) {
        return NextResponse.json(
          { success: false, error: 'Session not found' },
          { status: 404 }
        );
      }

      session = {
        ...existingSession,
        name,
        input: { userStories },
        // Reset phases when requirements change
        phases: {
          phase1: null,
          phase2: null,
          phase3: null
        }
      };

      await saveSession(session);
    } else {
      // Create new session
      session = await createSession(name, userStories);
    }

    return NextResponse.json({
      success: true,
      sessionId: session.id,
      phase: 1,
      nextPhaseReady: false,
      message: sessionId ? 'Session updated successfully' : 'Session created successfully'
    });

  } catch (error) {
    console.error('Error creating/updating session:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to process session' },
      { status: 500 }
    );
  }
}