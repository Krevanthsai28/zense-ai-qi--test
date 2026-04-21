'use client';

import React, { useState } from 'react';
import { Plus, Minus, Upload, FileText } from 'lucide-react';

interface StoryInputProps {
  onSubmit: (stories: string[]) => void;
  isLoading: boolean;
}

export const StoryInput: React.FC<StoryInputProps> = ({ onSubmit, isLoading }) => {
  const [stories, setStories] = useState<string[]>(['']);
  const [sessionName, setSessionName] = useState('');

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Filter out empty stories
    const validStories = stories.filter(story => story.trim() !== '');
    
    if (validStories.length === 0) {
      alert('Please enter at least one user story');
      return;
    }
    
    if (!sessionName.trim()) {
      alert('Please enter a session name');
      return;
    }
    
    onSubmit(validStories);
  };

  const loadSampleStories = () => {
    const sampleStories = [
      `As a first-time sailor using the Virgin Voyages web app, I want to search voyages and complete my booking easily so that I can plan my cruise without any confusion.

Acceptance Criteria:
- User can filter voyages by departure port, date, and destination.
- Voyage details page must display itinerary, ship info, and cabin options.
- User can select a cabin, enter traveler details, and proceed to secure payment.
- Successful payment triggers a confirmation page and email with booking details.
- User can view the booked voyage in their account dashboard after login.`
    ];
    
    setStories(sampleStories);
    setSessionName('Virgin Voyages Demo');
  };

  return (
    <div className="bg-white rounded-lg shadow-md p-6 mb-6">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-semibold text-slate-900">User Stories Input</h2>
        <button
          type="button"
          onClick={loadSampleStories}
          className="inline-flex items-center px-3 py-2 border border-slate-300 rounded-md text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
        >
          <FileText className="w-4 h-4 mr-2" />
          Load Sample
        </button>
      </div>
      
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Session Name */}
        <div>
          <label htmlFor="sessionName" className="block text-sm font-medium text-slate-700 mb-2">
            Session Name
          </label>
          <input
            type="text"
            id="sessionName"
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            placeholder="Enter a name for this session (e.g., 'Login Module Stories')"
            className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary-500"
            disabled={isLoading}
          />
        </div>

        {/* User Stories */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-3">
            User Stories
          </label>
          
          <div className="space-y-3">
            {stories.map((story, index) => (
              <div key={index} className="flex items-start space-x-3">
                <div className="flex-1">
                  <textarea
                    value={story}
                    onChange={(e) => updateStory(index, e.target.value)}
                    placeholder={`Enter user story ${index + 1} (e.g., "As a user, I want to login so that I can access my account")`}
                    rows={3}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none"
                    disabled={isLoading}
                  />
                </div>
                
                <div className="flex flex-col space-y-2 mt-1">
                  {stories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeStory(index)}
                      className="p-1 text-error-600 hover:text-error-800 disabled:opacity-50"
                      disabled={isLoading}
                      title="Remove story"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                  )}
                  
                  {index === stories.length - 1 && (
                    <button
                      type="button"
                      onClick={addStory}
                      className="p-1 text-primary-600 hover:text-primary-800 disabled:opacity-50"
                      disabled={isLoading}
                      title="Add story"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Submit Button */}
        <div className="pt-4">
          <button
            type="submit"
            disabled={isLoading}
            className={`w-full flex justify-center items-center px-4 py-3 border border-transparent text-base font-medium rounded-md text-white ${
              isLoading
                ? 'bg-slate-400 cursor-not-allowed'
                : 'bg-primary-600 hover:bg-primary-700'
            } focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 transition-colors`}
          >
            {isLoading ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-3"></div>
                Processing Stories...
              </>
            ) : (
              <>
                <Upload className="w-5 h-5 mr-2" />
                Start Multi-Agent Processing
              </>
            )}
          </button>
        </div>
      </form>

      <div className="mt-4 p-4 bg-blue-50 rounded-lg">
        <h3 className="text-sm font-medium text-blue-900 mb-2">What happens next:</h3>
        <ol className="text-sm text-blue-800 space-y-1">
          <li><span className="font-medium">Phase 1:</span> AI Business Analyst evaluates stories using INVEST & USQS frameworks</li>
          <li><span className="font-medium">Phase 2:</span> AI QA Architect generates comprehensive test cases with risk analysis</li>
          <li><span className="font-medium">Phase 3:</span> AI Automation Expert creates complete Playwright test framework</li>
        </ol>
      </div>
    </div>
  );
};