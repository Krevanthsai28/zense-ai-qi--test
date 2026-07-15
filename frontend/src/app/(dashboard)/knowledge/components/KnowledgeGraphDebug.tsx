'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { listItems } from '../api';

interface DebugInfo {
  totalItems: number;
  itemsByType: Record<string, number>;
  modules: Array<{
    id: string;
    title: string;
    extractedModule: string;
    contentType: string;
  }>;
  testCasesAndDefects: Array<{
    id: string;
    title: string;
    contentType: string;
    module?: string;
  }>;
}

export function KnowledgeGraphDebug({ projectId }: { projectId: string }) {
  const [debugInfo, setDebugInfo] = useState<DebugInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchDebugInfo = async () => {
      try {
        const response = await listItems(projectId, { limit: 1000 });
        const items = response.items || [];

        const itemsByType: Record<string, number> = {};
        const modules: DebugInfo['modules'] = [];
        const testCasesAndDefects: DebugInfo['testCasesAndDefects'] = [];

        for (const item of items) {
          const rawType = String(item.contentType || 'unknown');
          const normalizedType = rawType.toLowerCase().replace(/\s+/g, '_');
          const contentType =
            normalizedType === 'testcase' || normalizedType === 'test' || normalizedType === 'tests'
              ? 'test_case'
              : normalizedType === 'defect' || normalizedType === 'defects' || normalizedType === 'issue'
              ? 'bug'
              : normalizedType;
          itemsByType[contentType] = (itemsByType[contentType] || 0) + 1;

          if (contentType === 'test_case' || contentType === 'bug') {
            testCasesAndDefects.push({
              id: item.id,
              title: item.title,
              contentType,
               module: String((item.metadata as Record<string, unknown>)?.module ?? 'N/A'),
            });
          }

          if (
            contentType === 'requirement' ||
            contentType === 'user_story' ||
            contentType === 'documentation'
          ) {
            modules.push({
              id: item.id,
              title: item.title,
               extractedModule: String((item.metadata as Record<string, unknown>)?.module ?? 'Not extracted'),
              contentType,
            });
          }
        }

        setDebugInfo({
          totalItems: items.length,
          itemsByType,
          modules: modules.slice(0, 10),
          testCasesAndDefects,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
        console.error('Debug fetch error:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchDebugInfo();
  }, [projectId]);

  if (loading)
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="text-sm text-muted-foreground">Loading debug info...</div>
        </CardContent>
      </Card>
    );
  if (error)
    return (
      <Card className="border-red-200">
        <CardContent className="pt-6">
          <div className="text-sm text-red-600">Error: {error}</div>
        </CardContent>
      </Card>
    );
  if (!debugInfo)
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="text-sm text-muted-foreground">No debug info available</div>
        </CardContent>
      </Card>
    );

  return (
    <Tabs defaultValue="overview" className="w-full mt-4">
      <TabsList className="grid w-full grid-cols-3 mb-4">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="modules">Modules ({debugInfo.modules.length})</TabsTrigger>
        <TabsTrigger value="tests">
          Tests/Defects ({debugInfo.testCasesAndDefects.length})
        </TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Content Type Distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2">
              {Object.entries(debugInfo.itemsByType).map(([type, count]) => (
                <div key={type} className="flex justify-between items-center p-2 bg-slate-50 rounded text-sm">
                  <span className="font-mono">{type}</span>
                  <Badge>{count}</Badge>
                </div>
              ))}
            </div>
            <div className="mt-4 p-3 bg-blue-50 rounded text-sm border border-blue-200">
              <strong>Total Items:</strong> {debugInfo.totalItems}
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="modules" className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Sample Module Extraction</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {debugInfo.modules.length === 0 ? (
                <div className="text-sm text-gray-500">No modules found</div>
              ) : (
                debugInfo.modules.map((item) => (
                  <div key={item.id} className="p-2 border rounded text-xs bg-slate-50">
                    <div className="font-mono text-gray-600 mb-1">ID: {item.id.slice(-8)}</div>
                    <div>
                      <span className="font-semibold">Title:</span>{' '}
                      <span className="text-gray-700">{item.title.slice(0, 60)}</span>
                    </div>
                    <div>
                      <span className="font-semibold">Module:</span>{' '}
                      <Badge
                        variant={
                          item.extractedModule === 'Not extracted' ? 'outline' : 'default'
                        }
                        className="ml-1 text-xs"
                      >
                        {item.extractedModule.slice(0, 40)}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="tests" className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Test Cases & Defects</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {debugInfo.testCasesAndDefects.length === 0 ? (
                <div className="p-3 bg-yellow-50 rounded text-xs text-yellow-800 border border-yellow-200">
                  ⚠️ No test cases or defects found in KB!
                </div>
              ) : (
                debugInfo.testCasesAndDefects.map((item) => (
                  <div key={item.id} className="p-2 border rounded text-xs bg-slate-50">
                    <div className="font-mono text-gray-600 mb-1">ID: {item.id.slice(-8)}</div>
                    <div>
                      <span className="font-semibold">Title:</span>{' '}
                      <span className="text-gray-700">{item.title.slice(0, 50)}</span>
                    </div>
                    <div className="flex gap-2 mt-1">
                      <Badge variant="outline" className="text-xs">
                        {item.contentType}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}

