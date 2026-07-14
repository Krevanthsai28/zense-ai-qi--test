'use client';

/**
 * ZenseAI.QI Knowledge Base - Main Page
 * 
 * Features:
 * - Knowledge Explorer with search
 * - Traceability Matrix
 * - Coverage Dashboard
 * - Connector Management
 */

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { KnowledgeExplorer } from './components/KnowledgeExplorer';
import { TraceabilityMatrix } from './components/TraceabilityMatrix';
import { CoverageDashboard } from './components/CoverageDashboard';
import { ConnectorManager } from './components/ConnectorManager';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { KnowledgeBaseSelector } from './components/KnowledgeBaseSelector';
import { 
  Search, 
  GitBranch, 
  BarChart3, 
  Plug, 
  Database,
  Brain,
  Share2,
} from 'lucide-react';

export default function KnowledgeBasePage() {
  const [selectedKnowledgeBase, setSelectedKnowledgeBase] = useState<string | null>(null);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 shadow-lg shadow-purple-500/25">
              <Brain className="h-6 w-6 text-white" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">Knowledge Base</h2>
              <p className="text-sm text-muted-foreground mt-1">
                RAG-powered shared knowledge across all agents
              </p>
            </div>
          </div>
          
          <KnowledgeBaseSelector 
            selectedKnowledgeBase={selectedKnowledgeBase}
            onSelectKnowledgeBase={setSelectedKnowledgeBase}
          />
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 p-6">
        {!selectedKnowledgeBase ? (
          <Card className="max-w-2xl mx-auto mt-20">
            <CardHeader className="text-center">
              <Database className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <CardTitle>Select a Knowledge Base</CardTitle>
              <CardDescription>
                Choose a knowledge base to explore, view traceability,
                and manage data source connectors.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <Tabs defaultValue="explorer" className="space-y-6">
            {/* Show different tabs for Global Knowledge vs regular knowledge bases */}
            {selectedKnowledgeBase === 'global' ? (
              // Global Knowledge: Only Explorer and Connectors (no traceability/coverage)
              <TabsList className="grid grid-cols-2 w-full max-w-md">
                <TabsTrigger value="explorer" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <Search className="h-4 w-4" />
                  Explorer
                </TabsTrigger>
                <TabsTrigger value="connectors" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <Plug className="h-4 w-4" />
                  Manage
                </TabsTrigger>
              </TabsList>
            ) : (
              // Regular knowledge bases: All tabs
              <TabsList className="grid grid-cols-5 w-full max-w-4xl">
                <TabsTrigger value="explorer" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <Search className="h-4 w-4" />
                  Explorer
                </TabsTrigger>
                <TabsTrigger value="traceability" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <GitBranch className="h-4 w-4" />
                  Traceability
                </TabsTrigger>
                <TabsTrigger value="coverage" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <BarChart3 className="h-4 w-4" />
                  Coverage
                </TabsTrigger>
                <TabsTrigger value="knowledge-graph" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <Share2 className="h-4 w-4" />
                  Knowledge Graph
                </TabsTrigger>
                <TabsTrigger value="connectors" className="flex items-center gap-2 data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
                  <Plug className="h-4 w-4" />
                  Connectors
                </TabsTrigger>
              </TabsList>
            )}

            <TabsContent value="explorer">
              <KnowledgeExplorer projectId={selectedKnowledgeBase} />
            </TabsContent>

            {/* Traceability and Coverage only for regular knowledge bases */}
            {selectedKnowledgeBase !== 'global' && (
              <>
                <TabsContent value="traceability">
                  <TraceabilityMatrix projectId={selectedKnowledgeBase} />
                </TabsContent>

                <TabsContent value="coverage">
                  <CoverageDashboard projectId={selectedKnowledgeBase} />
                </TabsContent>

                <TabsContent value="knowledge-graph">
                  <KnowledgeGraphView projectId={selectedKnowledgeBase} />
                </TabsContent>
              </>
            )}

            <TabsContent value="connectors">
              <ConnectorManager projectId={selectedKnowledgeBase} />
            </TabsContent>
          </Tabs>
        )}
      </div>
    </div>
  );
}
