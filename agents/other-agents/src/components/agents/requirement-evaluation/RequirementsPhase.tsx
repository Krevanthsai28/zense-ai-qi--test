'use client';

import React, { useState } from 'react';
import { Session } from '@/types';
import { ArrowLeft, Plus, Minus, Save, FileText, Loader2 } from 'lucide-react';

interface RequirementsPhaseProps {
  session: Session | null;
  setSession: (session: Session | null) => void;
  onBack: () => void;
  error: string | null;
  setError: (error: string | null) => void;
}

export const RequirementsPhase: React.FC<RequirementsPhaseProps> = ({
  session,
  setSession,
  onBack,
  error,
  setError
}) => {
  const [stories, setStories] = useState<string[]>(
    session?.input?.userStories || ['']
  );
  const [sessionName, setSessionName] = useState(session?.name || '');
  const [isSaving, setIsSaving] = useState(false);

  const addStory = () => {
    setStories([...stories, '']);
  };

  const removeStory = (index: number) => {
    if (stories.length > 1) {
      const newStories = stories.filter((_, i) => i !== index);
      setStories(newStories);
    }
  };

  const updateStory = (index: number, value: string) => {
    const newStories = [...stories];
    newStories[index] = value;
    setStories(newStories);
  };

  const loadSampleStories = () => {
    const sampleStory = `As a first-time sailor using the Virgin Voyages web app, I want to search voyages and complete my booking easily so that I can plan my cruise without any confusion.

Acceptance Criteria:
AC1: User can filter voyages by departure port, date, and destination.
AC2: Voyage details page must display itinerary, ship info, and cabin options.
AC3: User can select a cabin, enter traveler details, and proceed to secure payment.
AC4: Successful payment triggers a confirmation page and email with booking details.
AC5: User can view the booked voyage in their account dashboard after login.`;

    setStories([sampleStory]);
    setSessionName('Virgin Voyages Demo');
  };

  const handleSave = async () => {
    setError(null);
    setIsSaving(true);

    try {
      // Filter out empty stories
      const validStories = stories.filter(story => story.trim() !== '');
      
      if (validStories.length === 0) {
        setError('Please enter at least one user story');
        setIsSaving(false);
        return;
      }
      
      if (!sessionName.trim()) {
        setError('Please enter a session name');
        setIsSaving(false);
        return;
      }

      // Create or update session
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session?.id,
          name: sessionName.trim(),
          userStories: validStories
        })
      });

      if (!response.ok) {
        throw new Error('Failed to save session');
      }

      const data = await response.json();
      
      // Create or update session object
      const newSession: Session = {
        id: data.sessionId,
        name: sessionName.trim(),
        created: session?.created || new Date(),
        currentPhase: 1,
        status: 'input',
        input: { userStories: validStories },
        phases: {
          phase1: null,
          phase2: null,
          phase3: null
        }
      };

      setSession(newSession);
      setIsSaving(false);
      onBack();

    } catch (error) {
      console.error('Error saving requirements:', error);
      setError(error instanceof Error ? error.message : 'An error occurred while saving');
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={onBack}
            className="inline-flex items-center text-slate-600 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-5 h-5 mr-2" />
            Back to Dashboard
          </button>
          
          <button
            onClick={loadSampleStories}
            className="inline-flex items-center px-3 py-2 border border-slate-300 rounded-md text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
          >
            <FileText className="w-4 h-4 mr-2" />
            Load Sample
          </button>
        </div>

        <div className="bg-white rounded-lg shadow-sm border p-8">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">
            Add Requirements
          </h1>
          <p className="text-slate-600 mb-8">
            Input your user stories and requirements to begin the AI-powered analysis and test generation process.
          </p>

          <div className="space-y-6">
            {/* Session Name */}
            <div>
              <label htmlFor="sessionName" className="block text-sm font-medium text-slate-700 mb-2">
                Session Name *
              </label>
              <input
                type="text"
                id="sessionName"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                placeholder="Enter a descriptive name for this session (e.g., 'Login Module Stories')"
                className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                disabled={isSaving}
              />
            </div>

            {/* User Stories */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <label className="block text-sm font-medium text-slate-700">
                  User Stories *
                </label>
                <button
                  type="button"
                  onClick={addStory}
                  className="inline-flex items-center px-3 py-1 text-sm border border-slate-300 rounded-md text-slate-700 bg-white hover:bg-slate-50"
                  disabled={isSaving}
                >
                  <Plus className="w-4 h-4 mr-1" />
                  Add Story
                </button>
              </div>
              
              <div className="space-y-4">
                {stories.map((story, index) => (
                  <div key={index} className="flex gap-3">
                    <div className="flex-1">
                      <div className="flex items-center mb-2">
                        <span className="text-sm font-medium text-slate-500 mr-3">
                          Story {index + 1}
                        </span>
                        {stories.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeStory(index)}
                            className="text-red-500 hover:text-red-700 p-1"
                            disabled={isSaving}
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <textarea
                        value={story}
                        onChange={(e) => updateStory(index, e.target.value)}
                        placeholder="As a [user type], I want [goal] so that [benefit]..."
                        className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                        rows={3}
                        disabled={isSaving}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-sm text-slate-500 mt-2">
                Enter user stories in the standard format: "As a [user type], I want [goal] so that [benefit]"
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-6 border-t">
              <div className="text-sm text-slate-500">
                {stories.filter(s => s.trim()).length} user stories entered
              </div>
              
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onBack}
                  className="px-6 py-3 border border-slate-300 rounded-lg text-slate-700 font-medium hover:bg-slate-50 transition-colors"
                  disabled={isSaving}
                >
                  Cancel
                </button>
                
                <button
                  onClick={handleSave}
                  disabled={isSaving || stories.filter(s => s.trim()).length === 0}
                  className="inline-flex items-center px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="w-5 h-5 mr-2" />
                      Save Requirements
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Tips Section */}
        <div className="mt-8 bg-blue-50 rounded-lg p-6 border border-blue-200">
          <h3 className="text-lg font-semibold text-blue-900 mb-3">
            💡 Tips for Writing Effective User Stories
          </h3>
          <ul className="space-y-2 text-blue-800">
            <li className="flex items-start gap-2">
              <span className="font-medium">•</span>
              <span>Use the format: "As a [user type], I want [goal] so that [benefit]"</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-medium">•</span>
              <span>Keep stories focused on user value and outcomes</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-medium">•</span>
              <span>Make stories testable with clear acceptance criteria</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-medium">•</span>
              <span>Ensure stories are independent and deliverable</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};